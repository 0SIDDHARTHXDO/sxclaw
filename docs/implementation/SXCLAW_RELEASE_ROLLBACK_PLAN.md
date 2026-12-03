# SXCLAW — Release Rollback Plan

**AH correction, 2026-11-07: no application-version rollback is certified.** The previous instructions to reinstall an older version over a newer profile are withdrawn. No installer upgrade/downgrade pair has been executed in an authorized disposable environment.

| Scenario | Current classification |
|---|---|
| Older binary with newer profile | Unverified and potentially schema-incompatible; do not attempt on original data. |
| Installer upgrade/uninstall | Configuration requests profile retention; execution and preservation are unverified. |
| Runtime hydration retry | Retry is not application-version rollback. Test the actual failure path separately. |
| Staged extension replacement | Existing implementation/tests are feature-specific; not a guarantee for arbitrary VSIX or app downgrade. |
| Database migration failure | Requires migration-specific tests and verified backups. No blanket preservation guarantee. |
| Profile corruption | Preserve original profile; diagnose using a disposable copy or separate fresh profile. |
| Encrypted credentials | Machine/user binding may prevent transfer. Never decrypt/export actual secrets as a recovery shortcut. |

## Prerequisites for a future validated procedure

1. Identify exact old/new application and schema versions.
2. Use an explicitly authorized disposable OS/profile with fake tokens and fixture projects.
3. Back up full closed profiles and source; verify backup readability without changing originals.
4. Test upgrade, interrupted upgrade, unsupported schema refusal, uninstall and recovery.
5. Verify file hashes, settings, extension state and credential behavior independently.
6. Record the supported direction/version pair and limitations before recommending it to users.

Distribution, recipient notifications, installation, data collection and signing each require separate authorization. Do not bypass Windows trust warnings. If a bad candidate has been distributed, halt distribution through the authorized channel; do not improvise a destructive downgrade procedure.
