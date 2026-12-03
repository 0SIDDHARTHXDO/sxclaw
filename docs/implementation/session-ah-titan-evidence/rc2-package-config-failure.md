# RC2 package configuration failure

The independent rc2 package check was **10 passed / 1 failed / 0 skipped**. Normal startup could not find Continue offline. This is not a passing package result despite the compound shell command returning0 from a later artifact/freeze command.

Root cause: build-06 ran plain `npm run build` and inherited the workspace hosted-auth build environment. Earlier regression runners explicitly cleared MAIN_VITE_SUPABASE_URL and MAIN_VITE_SUPABASE_PUBLISHABLE_KEY. The package script packaged existing out rather than rebuilding, so rc2 contained the wrong candidate configuration. E2E-enabled tests passed, but the dedicated normal no-E2E startup test correctly caught the mismatch.

Correction: rc3 build runs with explicit empty hosted-auth build variables, no signing credentials and no publication. It uses a distinct output and fail-stop runner. No production authentication policy was bypassed or weakened. Source is unchanged from rc2-source.json; generated bundle/config identity changes and must be verified independently.

The separate LNK1168 source build failure remains unresolved; this packaging correction does not fix or erase it.
