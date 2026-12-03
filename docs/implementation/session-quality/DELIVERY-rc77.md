# rc77 qualification — superseded by rc78

Full typecheck, build, runtime smoke and packaging passed. See rc77-artifact.json.

Packaged acceptance: six passed, one failed. Five designer journeys and saved Full/Reduced motion passed; live coding stopped at the old 15-second optional verification deadline. A direct Numes diagnostic subsequently produced OK with 13 output tokens, including 10 reasoning tokens, proving why the original eight-token limit was insufficient. rc78 supplies 256 tokens on the first probe and a bounded 45-second deadline.

The isolated Android run failed after cold boot, APK build and installation: Flutter did not reach started within 240 seconds. Guest diagnostics recorded a launcher edge-swipe input-dispatch ANR. Host free memory was around 5 GB, guest available memory around 1.6 GB. No packaging job ran concurrently. This is not a passed device preview qualification. See rc77-android-isolated.json and its preserved guest diagnostics.

User-profile database, encrypted secrets and Local State were backed up before installed-app changes; rc77-profile-backup.json records the path without credentials. This intermediate candidate was not installed.
