# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

## [0.1.1] - 2026-12-10

### Added

- First version, derived from gladys-mississauga-transit (the code base shared
  with gladys-stm, gladys-york-region-transit and the other networks).
- Next departures of every Adelaide bus, train and tram stop, in real time,
  without any key or account (open GTFS-Realtime trip updates), read at most
  once a minute (the feed is rebuilt every 60 s).
- Status of the six train lines and of the tram, from the open service alerts,
  read at most every 5 minutes; their header, written in Adelaide time, is read
  back in UTC, and a header still in the future makes every line unknown.
- The closest stops suggested from the house location; stop search by name
  or 5-digit number, in the stop list shipped with the image (regional coaches
  left out).
- Attribution of the CC BY 4.0 data in the status line and the docs.
- Dashboard widgets, scene triggers and scene actions.
- A pause per source after a 429, a 5xx or no answer (1 minute doubling up to
  6 hours, `Retry-After` kept), saved in `/data`; bounded response bodies; the
  configuration read again on `connected` until Gladys answers.

[Unreleased]: https://github.com/LM1LC3N7/gladys-adelaide-metro/compare/v0.1.1...HEAD
[0.1.1]: https://github.com/LM1LC3N7/gladys-adelaide-metro/releases/tag/v0.1.1
