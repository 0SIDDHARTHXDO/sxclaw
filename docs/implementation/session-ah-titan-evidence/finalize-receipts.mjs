import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
const base = 'docs/implementation/session-ah-titan-evidence/'
const source = JSON.parse(fs.readFileSync(base+'full-source-01.json'))
const unit = JSON.parse(fs.readFileSync(base+'regression-03/unit.json'))
const packaged = JSON.parse(fs.readFileSync(base+'package-01/full.json'))
const freeze = JSON.parse(fs.readFileSync(base+'regression-03/source.json'))
const scan = JSON.parse(fs.readFileSync(base+'package-01/supply-chain/package-scan.json'))
const artifact = JSON.parse(fs.readFileSync(base+'package-01/artifacts.json'))
if (packaged.stats.unexpected || packaged.stats.flaky || source.stats.unexpected || unit.numFailedTests) throw new Error('Gate failure; inspect before finalizing')
const evidence = {
  recordedAt: new Date().toISOString(), status: 'PARTIALLY COMPLETE', releaseVerdict: 'NO-GO full three-pillar/public release',
  source: { count: freeze.count, identity: freeze.identity, receipt: 'regression-03/source.json' },
  unit: { passed: unit.numPassedTests, failed: unit.numFailedTests, skipped: unit.numPendingTests, receipt: 'regression-03/unit.json' },
  sourceElectron: { ...source.stats, receipt: 'full-source-01.json' },
  packaged: { ...packaged.stats, receipt: 'package-01/full.json', version: '0.1.0-rc.ah.1', executable: 'release/session-ah-rc1/win-unpacked/SXCLAW.exe' },
  packageIdentity: { comparedBundles: artifact.bundles.length, mismatches: artifact.mismatches, files: artifact.artifacts.length, sourceMatch: artifact.taskJob.sourceMatch, binaryMatch: artifact.taskJob.binaryMatch, actualConfigReceipt: 'package-01/receipt.json' },
  packageStaticScan: { status: scan.status, files: scan.scannedFiles, matches: scan.matches.length, readErrors: scan.readErrors.length, limitation: scan.limitations },
  calibration: { cases: 62, truePass: 28, trueFail: 34, falsePass: 0, falseFail: 0, precisionLowerBound: 0.879, scope: 'Existing synthetic corpus, no real-world accuracy certification', receipt: 'calibration-01.log' },
  prd: { result: 'Structure only', sectionGroups: 115, backlogAreas: 30, receipt: 'prd-01.log' },
  realAdapters: { browser: 'browser-runtime-01.json', windowsUia: 'desktop-runtime-01/result.json', scope: 'Owned fixtures; not full model/permission task E2E' },
  incomplete: ['Account-data partition/migration','Browser pre-request network policy','Windows host scope/elevation/display privacy','Physical STT/TTS/multilingual duplex voice','Spoken cross-pillar tasks','Full integrated model-driven desktop workflow','Installer/upgrade/uninstall/rollback','Signing/update trust','Native notices/advisories','Manual screen-reader and long mixed-pillar soak']
}
fs.writeFileSync(base+'final-gates.json',JSON.stringify(evidence,null,2)+'\n',{flag:'wx'})
const matrixPath='docs/implementation/SESSION_AH_MASTER_CAPABILITY_MATRIX.json'
fs.copyFileSync(matrixPath,base+'matrix-before-final.json',fs.constants.COPYFILE_EXCL)
const matrix=JSON.parse(fs.readFileSync(matrixPath))
matrix.phase='AH implemented slice verified; full mission PARTIALLY COMPLETE'
matrix.updatedAt=evidence.recordedAt
matrix.currentVerifiedSlice=evidence
for(const row of matrix.features){
 if(['SEC-01','VOICE-01','VOICE-02','SEC-02','WIN-01','CROSS-04','EXT-02','PKG-01','AUTO-10'].includes(row.featureId)) row.productionPackageResult=`AH rc1 actual executable acceptance passed in ${packaged.stats.expected}-test suite. See package-01/full.json; scope remains the specific tested journeys.`
 if(row.featureId==='AUTO-04') {row.actualRuntimeResult='Real installed Chromium via production BrowserWorker completed owned local form action and refused credential field. Full agent/tool network boundary not established.';row.finalStatus='INTEGRATION VERIFIED'}
 if(row.featureId==='AUTO-06') {row.actualRuntimeResult='Production PowerShellDesktopHost invoked an exact owned visible WinForms button; PID and result file verified. Not full model-driven automation.';row.finalStatus='EXTERNAL-RUNTIME VERIFIED'}
 if(row.featureId==='AUTO-10') row.missingWork='Cron/exact-provider and cancellation repairs pass; scheduled tools remain deny-by-default. Wall-clock/sleep/restart and model-driven desktop scheduling acceptance incomplete.'
 if(row.featureId==='PKG-01') {row.finalStatus='PACKAGED VERIFIED';row.actualRuntimeResult=`New AH rc1 package launched actual production assets; ${packaged.stats.expected} selected packaged journeys passed.`;row.missingWork='Installer/clean-machine/full three-pillar capability acceptance remains separate.'}
}
fs.writeFileSync(matrixPath,JSON.stringify(matrix,null,2)+'\n')
const casePath=base+'directive-acceptance.json'
const cases=JSON.parse(fs.readFileSync(casePath))
const ext13=cases.cases.find(row=>row.id==='EXT-13')
ext13.status='PASSED';ext13.evidence=[base+'package-01/full.json'];ext13.limitation='Compatible VSIX fixtures in actual AH executable; not arbitrary extensions.'
const ext=cases.families.find(row=>row.family==='EXT');ext.passed=12;ext.notTested=0
fs.writeFileSync(casePath,JSON.stringify(cases,null,2)+'\n')
console.log(JSON.stringify({unit:evidence.unit,source:source.stats,packaged:packaged.stats,sourceIdentity:freeze.identity},null,2))
