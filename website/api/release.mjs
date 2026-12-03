import { createReleaseHandler } from '../lib/release.mjs'
export default createReleaseHandler({ repo: process.env.SXCLAW_RELEASE_REPO, token: process.env.SXCLAW_RELEASE_TOKEN })
