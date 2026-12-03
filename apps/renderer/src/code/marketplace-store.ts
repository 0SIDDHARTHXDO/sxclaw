/**
 * Session K — real extension catalog state for the Marketplace workspace.
 *
 * Every result and detail field comes from the configured Open VSX-compatible
 * registry. Search pages are fetched on demand; no catalog entry, rating,
 * verification badge or compatibility status is invented.
 */

import type {
  ExtensionCatalogDetail,
  ExtensionInstallReview,
  ExtensionCatalogSort,
  OpenVsxExtension
} from '@openassist/shared-contracts'
import { create } from 'zustand'
import { useExtensionsStore } from './extensions-store'

const PAGE_SIZE = 24

interface MarketplaceState {
  open: boolean
  query: string
  category: string | null
  sortBy: ExtensionCatalogSort
  results: readonly OpenVsxExtension[]
  total: number
  offset: number
  nextOffset: number
  hasMore: boolean
  loading: boolean
  loadingMore: boolean
  error: string | null
  detail: ExtensionCatalogDetail | null
  detailLoading: boolean
  detailError: string | null
  installing: boolean
  reviewing: boolean
  review: ExtensionInstallReview | null
  reviewError: string | null
  installNotice: string | null
  openMarketplace: () => Promise<void>
  closeMarketplace: () => void
  setQuery: (query: string) => void
  setCategory: (category: string | null) => void
  setSort: (sortBy: ExtensionCatalogSort) => void
  search: (reset?: boolean) => Promise<void>
  loadMore: () => Promise<void>
  openDetail: (extension: { namespace: string; name: string; version?: string | null }) => Promise<void>
  reviewDetail: () => Promise<void>
  confirmInstall: () => Promise<void>
  cancelReview: () => void
  closeDetail: () => void
}

let searchToken = 0
let detailToken = 0

export const useMarketplaceStore = create<MarketplaceState>((set, get) => {
  const runSearch = async (offset: number, append: boolean): Promise<void> => {
    const token = ++searchToken
    if (append) set({ loadingMore: true, error: null })
    else set({ loading: true, loadingMore: false, error: null, results: [], total: 0, offset: 0, nextOffset: 0, hasMore: false })
    try {
    const result = await window.desktopApi.extensions.search({
      query: get().query,
      offset,
      limit: PAGE_SIZE,
      category: get().category,
      sortBy: get().sortBy
    })
    if (token !== searchToken) return
    if (!result.ok) {
      set({ loading: false, loadingMore: false, error: `${result.error.code}: ${result.error.message}` })
      return
    }
    const merged = [...new Map((append ? [...get().results, ...result.data.results] : result.data.results)
      .map((entry) => [`${entry.namespace}.${entry.name}`.toLowerCase(), entry])).values()]
    set({
      loading: false,
      loadingMore: false,
      results: merged,
      total: result.data.total,
      offset: result.data.offset,
      nextOffset: result.data.offset + result.data.limit,
      hasMore: result.data.hasMore && result.data.results.length > 0
    })
    } catch (error) {
      if (token === searchToken) set({ loading: false, loadingMore: false, error: error instanceof Error ? error.message : 'Unable to load extensions.' })
    }
  }

  return {
    open: false,
    query: '',
    category: null,
    sortBy: 'downloads',
    results: [],
    total: 0,
    offset: 0,
    nextOffset: 0,
    hasMore: false,
    loading: false,
    loadingMore: false,
    error: null,
    detail: null,
    detailLoading: false,
    detailError: null,
    installing: false,
    reviewing: false,
    review: null,
    reviewError: null,
    installNotice: null,

    openMarketplace: async () => {
      set({ open: true })
      if (get().results.length === 0 && !get().loading) await get().search(true)
    },
    closeMarketplace: () => { ++detailToken; set({ open: false, detail: null, detailLoading: false, detailError: null, review: null, reviewError: null }) },

    setQuery: (query) => set({ query }),
    setCategory: (category) => {
      set({ category })
      void get().search(true)
    },
    setSort: (sortBy) => {
      set({ sortBy })
      void get().search(true)
    },

    search: async (reset = true) => reset ? await runSearch(0, false) : await get().loadMore(),
    loadMore: async () => {
      const { loading, loadingMore, hasMore, nextOffset } = get()
      if (loading || loadingMore || !hasMore) return
      await runSearch(nextOffset, true)
    },

    openDetail: async (extension) => {
      const token = ++detailToken
      set({ detailLoading: true, detailError: null, detail: null, installNotice: null, review: null, reviewError: null })
      try {
      const result = await window.desktopApi.extensions.catalogDetail({
        namespace: extension.namespace,
        name: extension.name,
        version: extension.version ?? null
      })
      if (token !== detailToken) return
      if (!result.ok) {
        set({ detailLoading: false, detailError: `${result.error.code}: ${result.error.message}` })
        return
      }
      set({ detailLoading: false, detail: result.data })
      } catch (error) {
        if (token === detailToken) set({ detailLoading: false, detailError: error instanceof Error ? error.message : 'Unable to load extension details.' })
      }
    },

    reviewDetail: async () => {
      const detail = get().detail
      if (detail === null || get().installing || get().reviewing) return
      set({ reviewing: true, reviewError: null, installNotice: null, review: null })
      const result = await window.desktopApi.extensions.reviewRegistryInstall({
        namespace: detail.namespace,
        name: detail.name,
        version: detail.version
      })
      if (!result.ok) {
        set({ reviewing: false, reviewError: `${result.error.code}: ${result.error.message}` })
        return
      }
      set({ reviewing: false, review: result.data })
    },

    confirmInstall: async () => {
      const review = get().review
      if (review === null || get().installing) return
      set({ installing: true, reviewError: null, installNotice: null })
      const result = await window.desktopApi.extensions.installReviewed({ token: review.token })
      if (!result.ok) {
        set({ installing: false, reviewError: `${result.error.code}: ${result.error.message}` })
        return
      }
      if ('runtimeInstalled' in result.data) window.dispatchEvent(new Event('sxclaw:runtime-packages-changed'))
      await useExtensionsStore.getState().load()
      set({
        installing: false,
        review: null,
        installNotice: review.tier === 'runtime' ? `Installed ${review.displayName ?? review.name}. Open Extension tools to use this package.` : `Installed ${review.namespace}.${review.name}@${review.version}. Review declared permissions in the Extensions panel before activation.`
      })
    },

    cancelReview: () => set({ review: null, reviewError: null }),

    closeDetail: () => { ++detailToken; set({ detail: null, detailLoading: false, detailError: null, installNotice: null, review: null, reviewError: null }) }
  }
})
