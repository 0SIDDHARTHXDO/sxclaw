# SXCLAW — Release cutover checklist

**AH correction, 2026-11-07: NOT APPROVED FOR CUTOVER.** Historical AG checkmarks did not establish full-product safety. AH reproduced an IPC admission defect and is repairing microphone lifetime/consent defects. The existing rc5 artifact predates these fixes.

## Required before any distribution

- [ ] Finish safety repairs and retain negative acceptance evidence.
- [ ] Define the exact verified feature subset; exclude unverified Voice/Automation claims.
- [ ] Freeze source, build a new candidate and test that actual candidate.
- [ ] Verify installer/upgrade/uninstall only in a separately authorized disposable environment.
- [ ] Review dependency/native-binary notices and include required texts in the distributed artifact.
- [ ] Record artifact identity and signing state. A checksum is not publisher authentication.
- [ ] Validate backup/recovery guidance; an installer setting is not an executed preservation test.
- [ ] Obtain explicit permission for the distribution channel and recipients.
- [ ] Agree on consent-aware diagnostics and support handling.

## Trust warnings

Do not bypass SmartScreen, UAC, antivirus, signature failures or organizational security policy. Stop and resolve publisher trust through an approved process. Do not instruct recipients to use “Run anyway.” Building from source does not itself certify safety.

## Stop conditions

Halt a release on unauthorized computer/audio activity, source/data loss, credential exposure, isolation failure, wrong artifact identity, failed signature verification, or unusable installation/recovery. Any external notification, upload, signing or publication requires its own authorization. This checklist does not grant that permission.
