# Homebridge Govee Scene Extractor

<p align="center">
  <img src="branding/icon.png" width="128" alt="Homebridge Govee Scene Extractor">
</p>

Companion Homebridge plugin. It learns Govee Tap-to-Runs from the stock Govee plugin and exposes one momentary HomeKit switch per scene name. A light with a local address gets the scene on the LAN (UDP 4003). A light with no local address gets the saved scene through Govee's cloud.

The npm package is `homebridge-govee-scene-extractor`.

## Install

From the Homebridge UI: **Plugins** → search `homebridge-govee-scene-extractor`.

Or:

```sh
npm install -g homebridge-govee-scene-extractor
```

This plugin requires the stock [homebridge-govee](https://github.com/homebridge-plugins/homebridge-govee) plugin running as well.

## What to know

- A light with LAN Control in the Govee app gets the scene on the local network. Restart the scene extractor after you turn LAN Control on so the scan can find its address.
- A light with no LAN Control, such as an H601F downlight, gets the same Tap-to-Run through Govee's cloud. That uses the login the stock Govee plugin already saved. If that login is missing, that light is skipped and the others still run.
- Tap-to-Run/Scenes across multiple devices will only be one Switch in HomeKit. Flipping that switch sends every linked recipe that is still checked. The device checkbox does not block that send. A light with a LAN address is sent locally, including one that is unchecked. A light with no LAN address is sent through Govee's cloud, and a Tap-to-Run made only of those lights still gets a switch.
- Brightness is a separate Govee command. On the LAN it is sent when a dump includes it. A cloud light receives the commands Govee stored for that Tap-to-Run, including brightness. The UI shows `Brightness: N%` on those rows.
- Remove drops a scene from this plugin. If Govee still has that Tap-to-Run, the next discovery brings it back.
- New or edited Tap-to-Runs, including `ptUrl` scenes and brightness, are read from Govee's Tap-to-Run list when this plugin starts and again when stock Govee finishes setup. Restart the scene extractor after you add one.

## How it works

1. Stock Govee dumps Tap-to-Run rules at startup (`[AWS]` `ptReal` scene codes, and `ttr rule debug` when debug is on). This plugin also reads the same Tap-to-Run list Govee fetched, which is where `ptUrl` scenes (such as curtain lights) are found. Stock Govee does not log those.
2. It associates device names to ids (stock Govee `lightDevices`, then optional `deviceMap`), and matches LAN IPs from a short UDP scan.
3. HomeKit gets one switch per scene name. The switch UUID is `govee-scene-extractor:<deviceId>:<sceneName>` for the chosen owner device.
4. On press: for each linked light that has a LAN address, turn on, then brightness if known, then the captured `ptReal` or `ptUrl` scene. A linked light with no LAN address receives the Tap-to-Run commands Govee stored for it, through Govee's cloud.

Plugin state lives in `~/.homebridge/govee-scene-extractor/state.json`. That is a sibling of stock Govee's `bwp91_cache` folder, not inside HAP `persist/`.

## Config

```json
{
  "platform": "GoveeSceneExtractor",
  "name": "Govee Scene Extractor"
}
```

Optional:

- `logPath` — leave unset to use `homebridge.log` in the Homebridge storage folder
- `deviceMap` — fallback name-to-id map if stock Govee config still has no id for a light
- `resetAfterMs` — how long the HomeKit switch stays on before flipping back (default `1000`)

Inclusion is controlled in the plugin UI, not `ignoreDevices`.
