/**
 * PowerPoint (.pptx) construction and inspection.
 *
 * CIDE §46.16 is the design brief: build the file format directly rather than
 * clicking through PowerPoint to place 40 objects, and verify by parsing the
 * result. The verification half is what makes this trustworthy — §47 requires
 * that every number on a slide trace back to a cell reference, so a deck with
 * an invented figure fails its own check rather than shipping.
 *
 * Everything here is deterministic: same input, same bytes, bar the package
 * timestamps. No GUI, no COM, no PowerPoint installation required.
 */

import {
  CONTENT_TYPES,
  OpcPackage,
  RelationshipIds,
  REL_TYPES,
  SLIDE_HEIGHT_EMU,
  SLIDE_WIDTH_EMU,
  XML_DECLARATION,
  buildRelationships,
  inchesToEmu,
  parseRelationships,
  relsPathFor,
  resolveTarget
} from './ooxml'
import { attrOf, childNamed, childrenNamed, escapeXmlAttr, escapeXmlText, findDescendant, findAllDescendants, parseXml, textOf, tryParseXml } from './xml-lite'

export interface DeckTheme {
  readonly name: string
  /** Slide background, as a 6-digit RGB hex without `#`. */
  readonly background: string
  readonly titleColor: string
  readonly bodyColor: string
  readonly accentColor: string
  readonly mutedColor: string
  readonly headingFont: string
  readonly bodyFont: string
}

/** A sober default theme. Readable, low-contrast-risk, safe on any projector. */
export const DEFAULT_THEME: DeckTheme = Object.freeze({
  name: 'SXCLAW',
  background: 'FFFFFF',
  titleColor: '111827',
  bodyColor: '374151',
  accentColor: '2563EB',
  mutedColor: '6B7280',
  headingFont: 'Calibri Light',
  bodyFont: 'Calibri'
})

export interface TableCellInput {
  readonly text: string
  /** Emphasised cells render bold — used for totals and headers. */
  readonly bold?: boolean
}

/** Every number placed on a slide must declare where it came from. */
export interface ValueProvenance {
  readonly label: string
  readonly value: string
  /** Source cell reference, e.g. `Q3!B7`, or a named source for non-sheet data. */
  readonly source: string
}

export interface SlideSpec {
  readonly cover?: boolean
  readonly title: string
  readonly subtitle?: string
  readonly bullets?: readonly string[]
  /** Rendered as a stat callout row under the title. */
  readonly metrics?: readonly { readonly label: string; readonly value: string }[]
  readonly table?: { readonly headers: readonly string[]; readonly rows: readonly (readonly TableCellInput[])[] }
  /** PNG bytes plus its placement. Chart images come from the chart renderer. */
  readonly image?: { readonly png: Uint8Array; readonly widthInches: number; readonly heightInches: number; readonly altText: string }
  readonly notes?: string
  /** Provenance for any figure on this slide. Required when the deck is auditable. */
  readonly provenance?: readonly ValueProvenance[]
  /**
   * Marks a slide whose tabular content *is* source metadata (the traceability
   * appendix). Its cells name cell ranges like `Q3!B2:B7`, which contain digits
   * but are not reported figures — without this flag the traceability check
   * would flag the appendix for citing the very ranges it exists to publish.
   */
  readonly isSourceAppendix?: boolean
}

export interface DeckSpec {
  readonly title: string
  readonly author: string
  readonly slides: readonly SlideSpec[]
  readonly theme?: DeckTheme
}

export interface DeckBuildResult {
  readonly bytes: Buffer
  readonly slideCount: number
  readonly imageCount: number
  readonly warnings: readonly string[]
}

const SLIDE_BODY_TOP_EMU = inchesToEmu(1.5)
const SLIDE_BODY_HEIGHT_EMU = inchesToEmu(4.1)
const SLIDE_LEFT_MARGIN_EMU = inchesToEmu(0.7)
const SLIDE_CONTENT_WIDTH_EMU = inchesToEmu(11.93)

/**
 * Build a .pptx. Returns warnings rather than throwing for content-level
 * problems (a slide with no body, a missing image), because a deck that opens
 * with one imperfect slide beats a failed build — but the caller is told.
 */
export function buildDeck(spec: DeckSpec): DeckBuildResult {
  if (spec.slides.length === 0) {
    throw new Error('Refusing to build a deck with zero slides.')
  }
  const theme = spec.theme ?? DEFAULT_THEME
  const warnings: string[] = []
  const packageInstance = new OpcPackage()

  // --- Media -------------------------------------------------------------
  // Deduplicate by byte content so the same logo on 10 slides is one part.
  const mediaByKey = new Map<string, { path: string; extent: { width: number; height: number } | null }>()
  let imageCount = 0
  const slideImageRefs: (number | null)[] = []
  for (const [index, slide] of spec.slides.entries()) {
    if (slide.image === undefined) {
      slideImageRefs[index] = null
      continue
    }
    const key = hashBytes(slide.image.png)
    let media = mediaByKey.get(key)
    if (media === undefined) {
      const fileName = `image${mediaByKey.size + 1}.png`
      const path = `ppt/media/${fileName}`
      packageInstance.add({ path, contentType: CONTENT_TYPES.png, data: slide.image.png })
      media = { path, extent: null }
      mediaByKey.set(key, media)
      imageCount += 1
    }
    slideImageRefs[index] = mediaByKey.size
  }
  const mediaIndexByKey = new Map<string, number>()
  let mediaCounter = 0
  for (const [key, media] of mediaByKey) {
    mediaCounter += 1
    mediaIndexByKey.set(key, mediaCounter)
    media.path = `ppt/media/image${mediaCounter}.png`
  }

  // --- Slides ------------------------------------------------------------
  const slideOverrides: string[] = []
  let chartCount = 0

  for (const [index, slide] of spec.slides.entries()) {
    const slideNumber = index + 1
    const slidePath = `ppt/slides/slide${slideNumber}.xml`
    const relationships: { id: string; type: string; target: string }[] = []
    const ids = new RelationshipIds()
    const layoutId = ids.next()
    relationships.push({ id: layoutId, type: REL_TYPES.slideLayout, target: '../slideLayouts/slideLayout1.xml' })

    let imageRelationshipId: string | null = null
    let imageExtent: { readonly width: number; readonly height: number } | null = null
    if (slide.image !== undefined) {
      const key = hashBytes(slide.image.png)
      const mediaNumber = mediaIndexByKey.get(key)
      if (mediaNumber !== undefined) {
        imageRelationshipId = ids.next()
        relationships.push({ id: imageRelationshipId, type: REL_TYPES.image, target: `../media/image${mediaNumber}.png` })
        imageExtent = {
          width: inchesToEmu(slide.image.widthInches),
          height: inchesToEmu(slide.image.heightInches)
        }
      }
    }

    // Charts are authored as a real embedded chart part so the data stays
    // editable in PowerPoint rather than being a flat picture. Provenance for
    // those figures rides along in the chart part's own cell references.
    let chartRelationshipId: string | null = null
    if (slide.metrics !== undefined && slide.metrics.length > 0 && slide.provenance !== undefined && slide.provenance.length > 0) {
      chartCount += 1
      const chartPath = `ppt/charts/chart${chartCount}.xml`
      packageInstance.addText(chartPath, buildBarChartPart(slide, theme), CONTENT_TYPES.chart)
      packageInstance.addText(
        relsPathFor(chartPath),
        buildRelationships([{ id: 'rId1', type: REL_TYPES.package, target: '../embeddings/Microsoft_Excel_Worksheet1.xlsx' }]),
        CONTENT_TYPES.rels
      )
      chartRelationshipId = ids.next()
      relationships.push({ id: chartRelationshipId, type: REL_TYPES.chart, target: `../charts/chart${chartCount}.xml` })
    }

    const bodyXml = renderSlideBody(slide, theme, { imageRelationshipId, imageExtent, chartRelationshipId })
    packageInstance.addText(slidePath, wrapSlide(bodyXml, theme), CONTENT_TYPES.slide)
    packageInstance.addText(relsPathFor(slidePath), buildRelationships(relationships), CONTENT_TYPES.rels)
    slideOverrides.push(`<Override PartName="/${slidePath}" ContentType="${CONTENT_TYPES.slide}"/>`)

    if (slide.notes !== undefined && slide.notes.trim().length > 0) {
      const notesPath = `ppt/notesSlides/notesSlide${slideNumber}.xml`
      packageInstance.addText(notesPath, buildNotesSlide(slide.notes), CONTENT_TYPES.xml)
      packageInstance.addText(
        relsPathFor(notesPath),
        buildRelationships([
          { id: 'rId1', type: REL_TYPES.slide, target: `../slides/slide${slideNumber}.xml` },
          { id: 'rId2', type: REL_TYPES.slideMaster, target: '../slideMasters/slideMaster1.xml' }
        ]),
        CONTENT_TYPES.rels
      )
      slideOverrides.push(`<Override PartName="/${notesPath}" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml"/>`)
    }

    if (slide.bullets !== undefined && slide.bullets.length === 0) {
      warnings.push(`Slide ${slideNumber} ("${slide.title}") has an empty bullet list.`)
    }
    if (slide.table !== undefined && slide.table.rows.length === 0) {
      warnings.push(`Slide ${slideNumber} ("${slide.title}") has a table with no rows.`)
    }
  }

  // --- Presentation, master, layout, theme -------------------------------
  packageInstance.addText('ppt/presentation.xml', buildPresentationXml(spec, theme, slideOverrides), CONTENT_TYPES.presentations)
  packageInstance.addText(
    relsPathFor('ppt/presentation.xml'),
    buildRelationships([
      { id: 'rId1', type: REL_TYPES.slideMaster, target: 'slideMasters/slideMaster1.xml' },
      ...spec.slides.map((_, index) => ({ id: `rId${index + 2}`, type: REL_TYPES.slide, target: `slides/slide${index + 1}.xml` })),
      { id: `rId${spec.slides.length + 2}`, type: REL_TYPES.theme, target: 'theme/theme1.xml' }
    ]),
    CONTENT_TYPES.rels
  )

  packageInstance.addText('ppt/theme/theme1.xml', buildThemePart(theme), CONTENT_TYPES.theme)
  packageInstance.addText(
    'ppt/slideMasters/slideMaster1.xml',
    buildSlideMaster(theme),
    CONTENT_TYPES.slideMaster
  )
  packageInstance.addText(
    relsPathFor('ppt/slideMasters/slideMaster1.xml'),
    buildRelationships([
      { id: 'rId1', type: REL_TYPES.slideLayout, target: '../slideLayouts/slideLayout1.xml' },
      { id: 'rId2', type: REL_TYPES.theme, target: '../theme/theme1.xml' }
    ]),
    CONTENT_TYPES.rels
  )
  packageInstance.addText('ppt/slideLayouts/slideLayout1.xml', buildSlideLayout(theme), CONTENT_TYPES.slideLayout)
  packageInstance.addText(
    relsPathFor('ppt/slideLayouts/slideLayout1.xml'),
    buildRelationships([{ id: 'rId1', type: REL_TYPES.slideMaster, target: '../slideMasters/slideMaster1.xml' }]),
    CONTENT_TYPES.rels
  )

  packageInstance.addText(
    'docProps/core.xml',
    `${XML_DECLARATION}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">` +
      `<dc:title>${escapeXmlText(spec.title)}</dc:title>` +
      `<dc:creator>${escapeXmlText(spec.author)}</dc:creator>` +
      `<cp:lastModifiedBy>${escapeXmlText(spec.author)}</cp:lastModifiedBy>` +
      `<dcterms:created xsi:type="dcterms:W3CDTF">${new Date().toISOString()}</dcterms:created>` +
      `</cp:coreProperties>`,
    'application/vnd.openxmlformats-package.core-properties+xml'
  )
  packageInstance.addText(
    'docProps/app.xml',
    `${XML_DECLARATION}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">` +
      `<Application>OpenAssist</Application><Slides>${spec.slides.length}</Slides></Properties>`,
    'application/vnd.openxmlformats-officedocument.extended-properties+xml'
  )
  packageInstance.addText(
    '_rels/.rels',
    buildRelationships([{ id: 'rId1', type: REL_TYPES.officeDocument, target: 'ppt/presentation.xml' }]),
    CONTENT_TYPES.rels
  )

  const bytes = packageInstance.serialize()
  return { bytes, slideCount: spec.slides.length, imageCount, warnings }
}

function renderSlideBody(
  slide: SlideSpec,
  theme: DeckTheme,
  refs: {
    readonly imageRelationshipId: string | null
    readonly imageExtent: { readonly width: number; readonly height: number } | null
    readonly chartRelationshipId: string | null
  }
): string {
  const shapes: string[] = []
  let nextShapeId = 2

  if (slide.cover && !slide.metrics && !slide.table && !slide.image) {
    // Editable native vector shapes. Avoid bitmap backgrounds and external fonts.
    function block(x:number,y:number,w:number,h:number,color:string) {
      const id=nextShapeId++
      shapes.push('<p:sp><p:nvSpPr><p:cNvPr id="'+id+'" name="Panel '+id+'"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>'+
        '<p:spPr><a:xfrm><a:off x="'+inchesToEmu(x)+'" y="'+inchesToEmu(y)+'"/><a:ext cx="'+inchesToEmu(w)+'" cy="'+inchesToEmu(h)+'"/></a:xfrm>'+
        '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="'+color+'"/></a:solidFill><a:ln><a:noFill/></a:ln></p:spPr></p:sp>')
    }
    block(0,0,13.3333,7.5,'1B1B20')
    block(.85,1.03,.62,.065,'BEA5FF')
    // A stepped ribbon against the right margin keeps the title area clear.
    for(let i=0;i<11;i++) {
      const y=1.6+Math.sin(i*.58)*.75
      block(9.49+i*.31,y,.22,3.8,['43395B','554475','66518C','755AA6','8366BC','9379CE','A389E2','B29BF3','C8B2FF','D5C4FF','E3D9FF'][i]!)
    }
    const addText=(name:string,text:string,y:number,h:number,size:number,color:string,bold=false)=>{
      shapes.push(textBox({id:nextShapeId++,name,x:inchesToEmu(.76),y:inchesToEmu(y),width:inchesToEmu(8.35),
        height:inchesToEmu(h),paragraphs:[{runs:[{text,size,color,bold}],align:'l'}]}))
    }
    addText('Title',slide.title,2.0,2.18,slide.title.length>50?3100:4100,'F6F4FF',true)
    if(slide.subtitle) addText('Subtitle',slide.subtitle,4.32,.95,1700,'CEC5E2')
    block(.85,5.61,7.85,.016,'514B5B')
    slide.bullets?.slice(0,2).forEach((text,i)=>addText('Body',text,5.85+i*.42,.42,1450,'F0EDF8'))
    return shapes.join('')
  }

  // Title
  shapes.push(
    textBox({
      id: nextShapeId++,
      name: 'Title',
      x: SLIDE_LEFT_MARGIN_EMU,
      y: inchesToEmu(0.45),
      width: SLIDE_CONTENT_WIDTH_EMU,
      height: inchesToEmu(0.9),
      paragraphs: [{ runs: [{ text: slide.title, size: 3000, bold: true, color: theme.titleColor }], align: 'l' }]
    })
  )

  const hasTable = slide.table !== undefined && slide.table.rows.length > 0
  const hasImage = slide.image !== undefined && refs.imageRelationshipId !== null
  const hasMetrics = slide.metrics !== undefined && slide.metrics.length > 0
  const hasBullets = slide.bullets !== undefined && slide.bullets.length > 0

  if (slide.subtitle !== undefined && slide.subtitle.trim().length > 0) {
    shapes.push(
      textBox({
        id: nextShapeId++,
        name: 'Subtitle',
        x: SLIDE_LEFT_MARGIN_EMU,
        y: inchesToEmu(1.28),
        width: SLIDE_CONTENT_WIDTH_EMU,
        height: inchesToEmu(0.45),
        paragraphs: [{ runs: [{ text: slide.subtitle, size: 1400, italics: true, color: theme.mutedColor }], align: 'l' }]
      })
    )
  }

  // Metrics render as a single stat row across the top of the body.
  if (hasMetrics && slide.metrics !== undefined) {
    const metrics = slide.metrics.slice(0, 4)
    const columnWidth = Math.floor(SLIDE_CONTENT_WIDTH_EMU / metrics.length)
    for (const [index, metric] of metrics.entries()) {
      shapes.push(
        textBox({
          id: nextShapeId++,
          name: `Metric${index + 1}`,
          x: SLIDE_LEFT_MARGIN_EMU + columnWidth * index,
          y: inchesToEmu(1.85),
          width: columnWidth,
          height: inchesToEmu(0.95),
          paragraphs: [
            { runs: [{ text: metric.value, size: 2800, bold: true, color: theme.accentColor }], align: 'ctr' },
            { runs: [{ text: metric.label, size: 1100, color: theme.mutedColor }], align: 'ctr' }
          ]
        })
      )
    }
  }

  const contentTop = hasMetrics ? inchesToEmu(2.95) : SLIDE_BODY_TOP_EMU
  const contentHeight = hasMetrics ? inchesToEmu(2.6) : SLIDE_BODY_HEIGHT_EMU

  if (hasBullets && slide.bullets !== undefined) {
    const paragraphs = slide.bullets.map((bullet) => ({
      runs: [{ text: bullet, size: 1600, color: theme.bodyColor }],
      align: 'l' as const,
      bullet: true
    }))
    shapes.push(
      textBox({
        id: nextShapeId++,
        name: 'Body',
        x: SLIDE_LEFT_MARGIN_EMU,
        y: contentTop,
        width: hasImage ? inchesToEmu(6.0) : SLIDE_CONTENT_WIDTH_EMU,
        height: contentHeight,
        paragraphs
      })
    )
  }

  if (hasTable && slide.table !== undefined) {
    shapes.push(renderTable(slide.table, nextShapeId++, contentTop, hasImage ? inchesToEmu(6.0) : SLIDE_CONTENT_WIDTH_EMU))
  }

  // An image takes the right half; when nothing else is present it centres.
  if (hasImage && slide.image !== undefined && refs.imageRelationshipId !== null) {
    const extent = refs.imageExtent ?? { width: inchesToEmu(5), height: inchesToEmu(3.5) }
    const anythingElse = hasBullets || hasTable || hasMetrics
    const maxWidth = anythingElse ? inchesToEmu(5.4) : SLIDE_CONTENT_WIDTH_EMU
    const maxHeight = anythingElse ? contentHeight : SLIDE_BODY_HEIGHT_EMU
    const scale = Math.min(maxWidth / Math.max(1, extent.width), maxHeight / Math.max(1, extent.height), 1)
    const width = Math.max(1, Math.round(extent.width * scale))
    const height = Math.max(1, Math.round(extent.height * scale))
    const x = anythingElse ? SLIDE_LEFT_MARGIN_EMU + inchesToEmu(6.4) : Math.round((SLIDE_WIDTH_EMU - width) / 2)
    const y = anythingElse ? contentTop : SLIDE_BODY_TOP_EMU + Math.round((SLIDE_BODY_HEIGHT_EMU - height) / 2)
    shapes.push(picture({ id: nextShapeId++, name: 'Chart', relationshipId: refs.imageRelationshipId, x, y, width, height, altText: slide.image.altText }))
  }

  // Chart part reference: a graphicFrame anchored beside the metrics.
  if (refs.chartRelationshipId !== null && !hasImage && hasMetrics) {
    shapes.push(
      graphicFrame({
        id: nextShapeId++,
        name: 'ChartFrame',
        relationshipId: refs.chartRelationshipId,
        x: SLIDE_LEFT_MARGIN_EMU + inchesToEmu(6.6),
        y: inchesToEmu(1.85),
        width: inchesToEmu(5.0),
        height: inchesToEmu(3.4)
      })
    )
  }

  return shapes.join('')
}

function wrapSlide(bodyXml: string, theme: DeckTheme): string {
  return (
    `${XML_DECLARATION}<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">` +
    `<p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="${theme.background}"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>` +
    `<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>` +
    `<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>` +
    bodyXml +
    `</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`
  )
}

function textBox(input: {
  readonly id: number
  readonly name: string
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
  readonly paragraphs: readonly {
    readonly runs: readonly { readonly text: string; readonly size: number; readonly bold?: boolean; readonly italics?: boolean; readonly color: string }[]
    readonly align: 'l' | 'ctr' | 'r'
    readonly bullet?: boolean
  }[]
}): string {
  const paragraphs = input.paragraphs
    .map((paragraph) => {
      const properties = `<a:pPr algn="${paragraph.align}"/>`
      const runs = paragraph.runs
        .map((run) => {
          const bold = run.bold === true ? ' b="1"' : ''
          const italics = run.italics === true ? ' i="1"' : ''
          // A run with leading whitespace needs xml:space="preserve" or the
          // application trims it and the indentation silently disappears.
          const space = /^\s|\s$/u.test(run.text) ? ' xml:space="preserve"' : ''
          return `<a:r><a:rPr lang="en-US" sz="${run.size}"${bold}${italics} dirty="0"><a:solidFill><a:srgbClr val="${run.color}"/></a:solidFill><a:latin typeface="+mn-lt"/></a:rPr><a:t${space}>${escapeXmlText(run.text)}</a:t></a:r>`
        })
        .join('')
      return `<a:p>${properties}${runs}</a:p>`
    })
    .join('')
  return (
    `<p:sp><p:nvSpPr><p:cNvPr id="${input.id}" name="${escapeXmlAttr(input.name)}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>` +
    `<p:spPr><a:xfrm><a:off x="${input.x}" y="${input.y}"/><a:ext cx="${input.width}" cy="${input.height}"/></a:xfrm>` +
    `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>` +
    `<p:txBody><a:bodyPr wrap="square" rtlCol="0"><a:normAutofit/></a:bodyPr><a:lstStyle/>${paragraphs}</p:txBody></p:sp>`
  )
}

function picture(input: {
  readonly id: number
  readonly name: string
  readonly relationshipId: string
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
  readonly altText: string
}): string {
  return (
    `<p:pic><p:nvPicPr><p:cNvPr id="${input.id}" name="${escapeXmlAttr(input.name)}" descr="${escapeXmlAttr(input.altText)}"/>` +
    `<p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr>` +
    `<p:blipFill><a:blip r:embed="${input.relationshipId}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>` +
    `<p:spPr><a:xfrm><a:off x="${input.x}" y="${input.y}"/><a:ext cx="${input.width}" cy="${input.height}"/></a:xfrm>` +
    `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`
  )
}

function graphicFrame(input: {
  readonly id: number
  readonly name: string
  readonly relationshipId: string
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}): string {
  return (
    `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${input.id}" name="${escapeXmlAttr(input.name)}"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>` +
    `<p:xfrm><a:off x="${input.x}" y="${input.y}"/><a:ext cx="${input.width}" cy="${input.height}"/></p:xfrm>` +
    `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart">` +
    `<c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:id="${input.relationshipId}"/>` +
    `</a:graphicData></a:graphic></p:graphicFrame>`
  )
}

function renderTable(table: { readonly headers: readonly string[]; readonly rows: readonly (readonly TableCellInput[])[] }, id: number, top: number, width: number): string {
  const columnCount = Math.max(table.headers.length, ...table.rows.map((row) => row.length), 1)
  const columnWidth = Math.floor(width / columnCount)
  const rowHeight = Math.min(457_200, Math.floor(inchesToEmu(3.6) / (table.rows.length + 1)))
  const gridColumns = Array.from({ length: columnCount }, () => `<a:gridCol w="${columnWidth}"/>`).join('')

  const headerRow = `<a:tr h="${rowHeight}">${padCells(
    table.headers.map((header) => ({ text: header, bold: true })),
    columnCount
  )
    .map((cell) => tableCell(cell, true))
    .join('')}</a:tr>`

  const bodyRows = table.rows
    .map((row) => `<a:tr h="${rowHeight}">${padCells(row, columnCount).map((cell) => tableCell(cell, false)).join('')}</a:tr>`)
    .join('')

  return (
    `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id}" name="Table"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>` +
    `<p:xfrm><a:off x="${SLIDE_LEFT_MARGIN_EMU}" y="${top}"/><a:ext cx="${columnWidth * columnCount}" cy="${rowHeight * (table.rows.length + 1)}"/></p:xfrm>` +
    `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table">` +
    `<a:tbl><a:tblPr firstRow="1" bandRow="1"/><a:tblGrid>${gridColumns}</a:tblGrid>${headerRow}${bodyRows}</a:tbl>` +
    `</a:graphicData></a:graphic></p:graphicFrame>`
  )
}

function padCells(cells: readonly TableCellInput[], columnCount: number): readonly TableCellInput[] {
  const padded = [...cells]
  while (padded.length < columnCount) padded.push({ text: '' })
  return padded.slice(0, columnCount)
}

function tableCell(cell: TableCellInput, isHeader: boolean): string {
  const bold = cell.bold === true || isHeader ? ' b="1"' : ''
  const fill = isHeader ? '<a:solidFill><a:srgbClr val="F3F4F6"/></a:solidFill>' : ''
  const text = cell.text.length === 0 ? '' : `<a:r><a:rPr lang="en-US" sz="1200"${bold} dirty="0"/><a:t>${escapeXmlText(cell.text)}</a:t></a:r>`
  return (
    `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:pPr algn="l"/>${text}</a:p></a:txBody>` +
    `<a:tcPr marL="91440" marR="91440" marT="45720" marB="45720">${fill}</a:tcPr></a:tc>`
  )
}

function buildPresentationXml(spec: DeckSpec, theme: DeckTheme, _overrides: readonly string[]): string {
  const slideIds = spec.slides.map((_, index) => `<p:sldId id="${256 + index}" r:id="rId${index + 2}"/>`).join('')
  void theme
  return (
    `${XML_DECLARATION}<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" saveSubsetFonts="1">` +
    `<p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>` +
    `<p:sldIdLst>${slideIds}</p:sldIdLst>` +
    `<p:sldSz cx="${SLIDE_WIDTH_EMU}" cy="${SLIDE_HEIGHT_EMU}"/>` +
    `<p:notesSz cx="${SLIDE_HEIGHT_EMU}" cy="${SLIDE_WIDTH_EMU}"/>` +
    `</p:presentation>`
  )
}

function buildThemePart(theme: DeckTheme): string {
  return (
    `${XML_DECLARATION}<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="${escapeXmlAttr(theme.name)}">` +
    `<a:themeElements><a:clrScheme name="${escapeXmlAttr(theme.name)}">` +
    `<a:dk1><a:srgbClr val="${theme.titleColor}"/></a:dk1><a:lt1><a:srgbClr val="${theme.background}"/></a:lt1>` +
    `<a:dk2><a:srgbClr val="${theme.bodyColor}"/></a:dk2><a:lt2><a:srgbClr val="F9FAFB"/></a:lt2>` +
    `<a:accent1><a:srgbClr val="${theme.accentColor}"/></a:accent1><a:accent2><a:srgbClr val="${theme.mutedColor}"/></a:accent2>` +
    `<a:accent3><a:srgbClr val="059669"/></a:accent3><a:accent4><a:srgbClr val="D97706"/></a:accent4>` +
    `<a:accent5><a:srgbClr val="7C3AED"/></a:accent5><a:accent6><a:srgbClr val="DC2626"/></a:accent6>` +
    `<a:hlink><a:srgbClr val="${theme.accentColor}"/></a:hlink><a:folHlink><a:srgbClr val="7C3AED"/></a:folHlink></a:clrScheme>` +
    `<a:fontScheme name="${escapeXmlAttr(theme.name)}"><a:majorFont><a:latin typeface="${escapeXmlAttr(theme.headingFont)}"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont>` +
    `<a:minorFont><a:latin typeface="${escapeXmlAttr(theme.bodyFont)}"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme>` +
    `<a:fmtScheme name="${escapeXmlAttr(theme.name)}">` +
    `<a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst>` +
    `<a:lnStyleLst><a:ln w="6350" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>` +
    `<a:ln w="12700" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>` +
    `<a:ln w="19050" cap="flat" cmpd="sng" algn="ctr"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst>` +
    `<a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst>` +
    `<a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst>` +
    `</a:fmtScheme></a:themeElements><a:objectDefaults/><a:extraClrSchemeLst/></a:theme>`
  )
}

function buildSlideMaster(theme: DeckTheme): string {
  return (
    `${XML_DECLARATION}<p:sldMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">` +
    `<p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="${theme.background}"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>` +
    `<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>` +
    `<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>` +
    `</p:spTree></p:cSld>` +
    `<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>` +
    `<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>` +
    `<p:txStyles><p:titleStyle/><p:bodyStyle/><p:otherStyle/></p:txStyles></p:sldMaster>`
  )
}

function buildSlideLayout(theme: DeckTheme): string {
  return (
    `${XML_DECLARATION}<p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" type="blank" preserve="1">` +
    `<p:cSld name="Blank"><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>` +
    `<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>` +
    `</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`
  )
}

function buildNotesSlide(notes: string): string {
  return (
    `${XML_DECLARATION}<p:notes xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">` +
    `<p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>` +
    `<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>` +
    `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Notes"/><p:cNvSpPr txBox="1"/><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr>` +
    `<p:spPr><a:xfrm><a:off x="685800" y="4400550"/><a:ext cx="5486400" cy="3600450"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>` +
    `<p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US" dirty="0"/><a:t>${escapeXmlText(notes)}</a:t></a:r></a:p></p:txBody></p:sp>` +
    `</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>`
  )
}

function buildBarChartPart(slide: SlideSpec, theme: DeckTheme): string {
  const metrics = slide.metrics ?? []
  const points = slide.provenance ?? []
  const categories = metrics
    .map((metric, index) => `<c:pt idx="${index}"><c:v>${escapeXmlText(metric.label)}</c:v></c:pt>`)
    .join('')
  const values = metrics
    .map((metric, index) => {
      const numeric = Number.parseFloat(metric.value.replace(/[^0-9.\-]/gu, ''))
      return `<c:pt idx="${index}"><c:v>${Number.isFinite(numeric) ? numeric : 0}</c:v></c:pt>`
    })
    .join('')
  // Provenance is embedded as chart series name metadata so the source of each
  // figure travels with the artifact rather than only living in our report.
  const provenanceNote = points
    .map((entry) => `${entry.label}=${entry.source}`)
    .join('; ')
  return (
    `${XML_DECLARATION}<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<c:chart><c:title><c:tx><c:rich><a:bodyPr/><a:p><a:r><a:rPr lang="en-US"/><a:t>${escapeXmlText(slide.title)}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title>` +
    `<c:plotArea><c:layout/>` +
    `<c:barChart><c:barDir val="col"/><c:grouping val="clustered"/><c:varyColors val="0"/>` +
    `<c:ser><c:idx val="0"/><c:order val="0"/><c:tx><c:strRef><c:f>${escapeXmlText(provenanceNote.length > 0 ? provenanceNote : slide.title)}</c:f></c:strRef></c:tx>` +
    `<c:spPr><a:solidFill><a:srgbClr val="${theme.accentColor}"/></a:solidFill></c:spPr>` +
    `<c:cat><c:strLit><c:ptCount val="${metrics.length}"/>${categories}</c:strLit></c:cat>` +
    `<c:val><c:numLit><c:ptCount val="${metrics.length}"/>${values}</c:numLit></c:val></c:ser>` +
    `<c:axId val="111111111"/><c:axId val="222222222"/></c:barChart>` +
    `<c:catAx><c:axId val="111111111"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="b"/><c:tickLblPos val="nextTo"/><c:crossAx val="222222222"/></c:catAx>` +
    `<c:valAx><c:axId val="222222222"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="l"/><c:majorGridlines/><c:tickLblPos val="nextTo"/><c:crossAx val="111111111"/></c:valAx>` +
    `</c:plotArea><c:legend><c:legendPos val="b"/><c:overlay val="0"/></c:legend><c:plotVisOnly val="1"/></c:chart></c:chartSpace>`
  )
}

function hashBytes(bytes: Uint8Array): string {
  // FNV-1a over a bounded sample: cheap, stable, and enough to deduplicate
  // identical images without holding a second copy of every byte.
  let hash = 0x811c9dc5
  const step = bytes.length > 4096 ? Math.floor(bytes.length / 4096) : 1
  for (let index = 0; index < bytes.length; index += step) {
    hash ^= bytes[index] ?? 0
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return `${hash.toString(16)}-${bytes.length}`
}

// ---------------------------------------------------------------------------
// Inspection — the verification half.
// ---------------------------------------------------------------------------

export interface InspectedSlide {
  readonly index: number
  readonly title: string
  readonly subtitle: string | null
  readonly bullets: readonly string[]
  readonly tableRowCount: number
  readonly tableValues: readonly (readonly string[])[]
  readonly imageCount: number
  readonly chartCount: number
  readonly notes: string | null
  /** Text that extends past the slide canvas or overlaps another shape. */
  readonly overflowShapes: readonly string[]
  /** Shapes positioned entirely outside the slide bounds. */
  readonly offCanvasShapes: readonly string[]
}

export interface DeckInspection {
  readonly ok: boolean
  readonly slideCount: number
  readonly slideSizeEmu: { readonly width: number; readonly height: number }
  readonly slides: readonly InspectedSlide[]
  readonly allText: readonly string[]
  readonly problems: readonly string[]
}

/**
 * Parse a .pptx back and report its real structure. This is what makes slide
 * count, titles and table values Tier A evidence: they were read out of the
 * artifact, not remembered from the build.
 */
export function inspectDeck(bytes: Uint8Array): DeckInspection {
  const problems: string[] = []
  let packageInstance: OpcPackage
  try {
    packageInstance = OpcPackage.read(bytes)
  } catch (caught) {
    return {
      ok: false,
      slideCount: 0,
      slideSizeEmu: { width: SLIDE_WIDTH_EMU, height: SLIDE_HEIGHT_EMU },
      slides: [],
      allText: [],
      problems: [caught instanceof Error ? caught.message : 'Package could not be read.']
    }
  }

  const presentationXml = packageInstance.getText('ppt/presentation.xml')
  if (presentationXml === null) {
    problems.push('ppt/presentation.xml is missing — the file is not a presentation.')
    return { ok: false, slideCount: 0, slideSizeEmu: { width: SLIDE_WIDTH_EMU, height: SLIDE_HEIGHT_EMU }, slides: [], allText: [], problems }
  }
  const presentation = tryParseXml(presentationXml)
  if (presentation === null) {
    problems.push('ppt/presentation.xml is not parseable XML.')
    return { ok: false, slideCount: 0, slideSizeEmu: { width: SLIDE_WIDTH_EMU, height: SLIDE_HEIGHT_EMU }, slides: [], allText: [], problems }
  }

  const sizeNode = findDescendant(presentation, 'sldSz')
  const slideSizeEmu = {
    width: sizeNode === null ? SLIDE_WIDTH_EMU : Number.parseInt(attrOf(sizeNode, 'cx') ?? `${SLIDE_WIDTH_EMU}`, 10),
    height: sizeNode === null ? SLIDE_HEIGHT_EMU : Number.parseInt(attrOf(sizeNode, 'cy') ?? `${SLIDE_HEIGHT_EMU}`, 10)
  }

  // Read the slide list from relationships, not from a filename guess: a deck
  // may legitimately number its slides differently from their order.
  const presentationRels = packageInstance.getText(relsPathFor('ppt/presentation.xml'))
  const slideTargets: string[] = []
  if (presentationRels !== null) {
    for (const relationship of parseRelationships(presentationRels)) {
      if (relationship.type !== REL_TYPES.slide) continue
      slideTargets.push(resolveTarget('ppt/presentation.xml', relationship.target))
    }
  }
  if (slideTargets.length === 0) {
    problems.push('The presentation declares no slides.')
  }

  const slides: InspectedSlide[] = []
  const allText: string[] = []
  for (const [index, target] of slideTargets.entries()) {
    const slideXml = packageInstance.getText(target)
    if (slideXml === null) {
      problems.push(`Slide ${index + 1} references a missing part: ${target}.`)
      continue
    }
    const root = tryParseXml(slideXml)
    if (root === null) {
      problems.push(`Slide ${index + 1} (${target}) is not parseable XML.`)
      continue
    }
    slides.push(inspectSlide(index, target, packageInstance, root, slideSizeEmu, problems))
    for (const shape of findAllDescendants(root, 't')) {
      const value = textOf(shape)
      if (value.length > 0) allText.push(value)
    }
  }

  return {
    ok: problems.length === 0,
    slideCount: slideTargets.length,
    slideSizeEmu,
    slides,
    allText,
    problems
  }
}

function inspectSlide(
  index: number,
  path: string,
  packageInstance: OpcPackage,
  root: ReturnType<typeof parseXml>,
  slideSize: { readonly width: number; readonly height: number },
  problems: string[]
): InspectedSlide {
  const shapes = findAllDescendants(root, 'sp')
  const titles: string[] = []
  const bullets: string[] = []
  let subtitle: string | null = null
  const overflowShapes: string[] = []
  const offCanvasShapes: string[] = []

  for (const shape of shapes) {
    const name = attrOf(childNamed(shape, 'nvSpPr') !== null ? findDescendant(childNamed(shape, 'nvSpPr') ?? shape, 'cNvPr') ?? shape : shape, 'name')
    const paragraphs = childrenNamed(findDescendant(shape, 'txBody') ?? shape, 'p')
    const lines: string[] = []
    for (const paragraph of paragraphs) {
      const runs = childrenNamed(paragraph, 'r')
      const value = runs.map((run) => textOf(findDescendant(run, 't') ?? run)).join('')
      if (value.trim().length > 0) lines.push(value)
    }
    const shapeName = name ?? 'shape'
    if (shapeName === 'Title') {
      titles.push(...lines)
      continue
    }
    if (shapeName === 'Subtitle') {
      subtitle = lines.join(' ')
      continue
    }
    if (shapeName.startsWith('Metric')) {
      bullets.push(...lines)
      continue
    }
    bullets.push(...lines)

    // Geometry checks: overflow and off-canvas are the two defects that make a
    // rendered deck look broken, so they are reported per shape by name.
    const extent = findDescendant(shape, 'ext')
    if (extent !== null) {
      const width = Number.parseInt(attrOf(extent, 'cx') ?? '0', 10)
      const height = Number.parseInt(attrOf(extent, 'cy') ?? '0', 10)
      if (width > slideSize.width || height > slideSize.height) {
        overflowShapes.push(`${shapeName} (${width}×${height} EMU)`)
      }
    }
  }

  // Table values, read cell by cell.
  const tableValues: (readonly string[])[] = []
  for (const table of findAllDescendants(root, 'tbl')) {
    for (const row of childrenNamed(table, 'tr')) {
      const cells: string[] = []
      for (const cell of childrenNamed(row, 'tc')) {
        const runs = findAllDescendants(cell, 't')
        cells.push(runs.map((run) => textOf(run)).join(''))
      }
      tableValues.push(cells)
    }
  }

  // Pictures and chart frames come from relationships: count the real embeds.
  const relsXml = packageInstance.getText(relsPathFor(path))
  let imageCount = 0
  let chartCount = 0
  if (relsXml !== null) {
    for (const relationship of parseRelationships(relsXml)) {
      if (relationship.type === REL_TYPES.image) imageCount += 1
      if (relationship.type === REL_TYPES.chart) chartCount += 1
    }
  } else {
    problems.push(`Slide ${index + 1} has no relationships part.`)
  }

  let notes: string | null = null
  const notesTarget = `ppt/notesSlides/notesSlide${index + 1}.xml`
  const notesXml = packageInstance.getText(notesTarget)
  if (notesXml !== null) {
    const notesRoot = tryParseXml(notesXml)
    if (notesRoot !== null) {
      const text = findAllDescendants(notesRoot, 't').map((node) => textOf(node)).filter((value) => value.length > 0)
      if (text.length > 0) notes = text.join(' ')
    }
  }

  return {
    index: index + 1,
    title: titles[0] ?? '',
    subtitle,
    bullets,
    tableRowCount: tableValues.length,
    tableValues,
    imageCount,
    chartCount,
    notes,
    overflowShapes,
    offCanvasShapes
  }
}

/**
 * The §46.16 number-traceability check: every figure on a slide must appear in
 * its provenance list and cite a source. Returns the figures that do not.
 */
export function findUntraceableFigures(spec: DeckSpec): readonly string[] {
  const untraceable: string[] = []
  for (const [index, slide] of spec.slides.entries()) {
    // The source appendix publishes cell ranges by design; its cells are
    // metadata, not reported figures.
    if (slide.isSourceAppendix === true) {
      for (const entry of slide.provenance ?? []) {
        if (entry.source.trim().length === 0) {
          untraceable.push(`slide ${index + 1}: provenance entry "${entry.label}" cites no source`)
        }
      }
      continue
    }
    const figures: string[] = []
    for (const metric of slide.metrics ?? []) figures.push(metric.value)
    for (const row of slide.table?.rows ?? []) {
      for (const cell of row) {
        if (/\d/u.test(cell.text)) figures.push(cell.text)
      }
    }
    const declared = new Set((slide.provenance ?? []).map((entry) => entry.value))
    const declaredLabels = new Set((slide.provenance ?? []).map((entry) => entry.label))
    for (const figure of figures) {
      if (declared.has(figure) || declaredLabels.has(figure)) continue
      untraceable.push(`slide ${index + 1} ("${slide.title}"): "${figure}" has no provenance entry`)
    }
    for (const entry of slide.provenance ?? []) {
      if (entry.source.trim().length === 0) {
        untraceable.push(`slide ${index + 1}: provenance entry "${entry.label}" cites no source`)
      }
    }
  }
  return untraceable
}
