.DEFAULT_GOAL := db

AVD ?= YHWH_Galaxy_S26_Ultra
APK ?= $(wildcard android/app/build/outputs/apk/release/app-release.apk)
NIX_ANDROID_SDK := $(firstword $(patsubst %/emulator/emulator,%,$(wildcard /nix/store/*-androidsdk/libexec/android-sdk/emulator/emulator)))
ANDROID_HOME ?= $(or $(ANDROID_SDK_ROOT),$(firstword $(wildcard $(HOME)/Android/Sdk $(HOME)/Android/sdk $(HOME)/Library/Android/sdk)),$(NIX_ANDROID_SDK))

.PHONY: db db-run
db:
	@printf '%s\n' '{"version":1,"kind":"launch","target":"db-run","auto":true,"title":"YHWH Mobile","notes":"# YHWH Mobile\n\nLaunch opens the local release APK in the host Android Emulator, building it if needed. Use `make db-run APK=` to rebuild from source. For a rebuild, run `npm ci` and use a full Android SDK with the build tools, NDK, CMake, and Emulator. Set `ANDROID_HOME` for a custom SDK location or `AVD` for a different virtual device."}'

db-run:
	ANDROID_HOME="$(ANDROID_HOME)" npm run android -- --variant release --no-bundler --device "$(AVD)" $(if $(APK),--binary "$(APK)")

# Ship a self-contained copy so a mobile checkout builds on its own.
CLOUD ?= ../yhwh-cloud
.PHONY: sync-source
sync-source:
	cp $(CLOUD)/box/sync.mjs src/cloud-sync.mjs
