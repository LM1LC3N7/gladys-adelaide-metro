# Adelaide Transit

The **next bus, train and tram departures** in real time and the **status of
the train lines and of the tram** near your home in Adelaide (South
Australia), in Gladys.

Unofficial integration: it is not affiliated with, nor endorsed by, Adelaide
Metro or the Government of South Australia. It carries no Adelaide Metro
logo, and its names do not use the brand (devices start with **Adelaide –**).

It was tested against the live open feeds, never in a real home: tell us on
the Gladys forum how it behaves for you.

## Get started in 3 steps

No technical knowledge is needed, and no account: there is **nothing to
create, no key**.

1. **Check the address of your house in Gladys**: _Settings → Houses_. The
   house must have a position on the map. The integration uses it to find the
   stops near you. The position stays in your Gladys.
2. **Install the integration** from the integration catalog, and accept the
   access to the house location. Open its configuration page and press
   **Save**, without filling anything in.
3. Open the **Discover** tab of the integration. The 3 stops closest to your
   home are offered there, with their name and the direction of their routes,
   e.g. "Adelaide – Stop D North Tce - North side (281 → Paradise)", as well as
   the **Adelaide – Trains and trams** device. Press **Add** on each one you
   want.

That's it. You now get the **next departures** at each stop and the status of
the train lines and of the tram.

The message at the top of the configuration page tells you what to do next.
For example: "Ready: 3 stops and the lines to add. Open the Discover tab…".

Device names start with **Adelaide –**, so they are easy to find in the device
list of Gladys. You can rename them freely in Gladys.

### Showing the departures on the dashboard

1. Open the dashboard, then press **Edit**.
2. Add a widget and choose **Adelaide departures**.
3. Choose the stop, then save.

The **Train and tram status** widget is added the same way.

Departures tracked in real time are green. Scheduled times carry a **~** and
are grey: "~12 min" means "scheduled in 12 minutes".

## Where the departures come from

- **Buses, trains and trams**: the real-time predictions of the open
  GTFS-Realtime feed (`gtfs.adelaidemetro.com.au`, no key), read once a minute
  for all your stops at once. The feed is rebuilt every 60 seconds: the
  integration does not read it more often than that, and the shortest interval
  you can set is 60 seconds.
- **Vehicles not tracked yet**: the feed only announces about the next half hour of a trip,
  even for a vehicle already on its way. The timetable of the stop completes it (grey,
  with a **~**). A vehicle shows once: as soon as it is tracked, its prediction replaces
  the scheduled time. A trip cancelled in the feed, a stop it skips and a vehicle seen
  going by are not shown, nor is one nobody can board: it ends its trip at
  the stop, or only lets passengers off.
  The regional coaches (LinkSA, Stateliner…), which the feed never has, are left out.
- **A time marked ~ is not a promise**: the trip may have been cancelled, or the vehicle
  may have gone by early, without the feed saying so. A vehicle late to leave its first
  stop goes off the list 30 seconds after its scheduled time, and comes back once it is
  tracked.
- **The timetable, the directions and the stop descriptions** come from Transitous, a free
  community service. Each of your stops asks it once every half hour (48 requests a
  day); a stop with a route filter at a busy place asks up to three times more, to find a
  rare route. The suggested stops and those you search are asked about once a day. A
  restart of the integration asks again.
- **If the timetable does not answer**, or does not cover today, the tracked vehicles still
  show, with "(incomplete list)" in the summary. If none is coming either, the stop says
  that the departures are unknown, never a wrong "no departure". The timetable is asked
  again a few minutes later, then ever less often while the failure lasts.
- **If the real time is down** for more than 5 minutes, the timetable takes over, with its
  **~** and "(real time unavailable)" in the summary; the widget, the scene action and the
  status line say it too. If the timetable is missing as well, the departures are unknown.
- **Train and tram status**: the open service alerts, read every 5 minutes
  (they are rebuilt every 5 minutes; 300 seconds is the shortest interval).

When a server answers with an error, is overloaded (HTTP 429, 5xx) or does not
answer, the integration leaves it alone for a minute, then 2, 4… up to 6
hours, or longer if the server asks for it (`Retry-After`, capped at 6 hours).
This pause survives a restart of the integration. One failed read changes
nothing on the devices. The lines show `Unknown` after about 3 minutes (3 failed
reads in a row at least); a stop that has neither real time nor timetable shows
999, an empty route and “No data right now” after about 7 minutes. The status line of the integration says
when the next try is, until the next good read. The widgets and the scene
actions say it too. A line disrupted or restored meanwhile starts its scenes,
once, at the first good read. After a shorter failure, or
one Gladys caused, "Departure approaching" may start late; beyond 5 minutes, it does not
announce the thresholds crossed meanwhile.

## Watching other stops (work, school…)

For a stop far from home:

1. At the bottom of the configuration page, press **Find a stop**. Type a
   street, a station or the stop number, e.g. "Adelaide Railway Station" or
   "North Tce".
2. The answer lists the stops with their number and the direction of their
   routes, e.g. `13294 — Stop D North Tce - North side (281 → …)`.
3. Copy the number (`13294`) in **Stops**, save, then add the stop in the
   **Discover** tab.

The number is the 5-digit one written on the stop sign and on the stop pages
of the operator's website (`…/stops/view/13294`). A railway station and its
tram stop have different numbers (Adelaide Railway Station is `16490`, its
tram stops `17753` and `18513`).

### Going further

The **Stops** field accepts several numbers separated by commas, a route
filter after `@` and a name after `:`.

| Entry                   | Meaning                                     |
| ----------------------- | ------------------------------------------- |
| `13294`                 | every route calling at stop 13294           |
| `13294@281`             | route 281 only                              |
| `13294@281\|288`        | routes 281 and 288                          |
| `13294@281:Bus to work` | route 281, displayed as "Bus to work"       |
| `16490@GAW`             | the Gawler line at Adelaide Railway Station |
| `17753@GLNELG`          | the Glenelg tram at its city stop           |

Routes are named by their short name, as signed: `281`, `H30`, `G10`, and for
the trains and the tram `BEL`, `GAW`, `GAWC`, `SALIS`, `OUTHA`, `OSBORN`,
`PTDOCK`, `GRNG`, `SEAFRD`, `NOAR`, `FLNDRS`, `GLNELG`, `BTANIC`, `FESTVL`.

## What each device holds

**Stop:**

- **Next departure**, **Departure 2**…: the minutes to wait. 999 means no
  departure is coming, neither tracked nor scheduled, or no data right now (the summary
  says which).
- **Next departure route**…: the route ("281", "GAW").
- **Next departures**: a summary, e.g. `281 3 min · 288 ~25 min` ("~": scheduled, not
  tracked).

**Trains and trams:** for each train line (Belair, Gawler, Outer Harbor,
Grange, Seaford, Flinders) and for the tram, a **status** (`Normal`,
`Disrupted`, `Notice` or `Unknown`) and the **message** of the alert. A line
groups its routes: Gawler is `GAW`, `GAWC` and `SALIS`; Outer Harbor is
`OUTHA`, `OSBORN` and `PTDOCK`; Seaford is `SEAFRD` and `NOAR`; the tram is
`GLNELG`, `BTANIC` and `FESTVL`.

No service, reduced service, major delays or a severe alert are a
disruption; any other announcement is a notice. In December 2026 the feed
marked every alert with an unknown effect and no severity: its alerts then
show as notices, not disruptions. Alerts about a single stop do not change the
status of a line. `Unknown`: the alerts feed is more than 30 minutes old (its
header moves every 15 minutes), dated in the future, or has not been read for
a while; the message of each line then says why, and after three such reads in
a row the integration status says it too.

## Scenes

**Triggers:**

- **Departure approaching**: a bus, train or tram **tracked live** gets under 1, 2, 3, 5, 10
  or 15 minutes. Example: "when the 281 is 5 minutes away, turn the hall light on".
  The scenes you already have keep working, without any change, except for a vehicle
  nobody can board there (the end of its trip, or a stop to get off only): it is not shown
  any more, and starts no scene.
- **Departure approaching (choice)**: the same, with one more choice, **Departures that
  count**. "Tracked live only", the initial setting, is the trigger above. "Also
  scheduled, not tracked" counts the times marked **~** too: the scene may then start for
  a vehicle that comes much later, has gone by early, or does not run. It does not start
  for a vehicle no longer tracked that was last more than 2 minutes early or late.
- For both:
  - A vehicle starts the scene once per passage for a given number of minutes, even when
    its time swings, or when it is first scheduled, then tracked (restarting the
    integration forgets it). If Gladys refuses the event, it is sent once more, at the
    next read, if it still holds.
  - A vehicle already under that number of minutes when it comes on the list does not
    start the scene, nor does one that has already left.
  - After a failure the alert may come late: write {{minutes}} in your message, rather
    than the number of minutes you chose.
  - The scene gets the stop, the route, the minutes, **Tracked live** (yes/no) and
    **Tracked or scheduled** (in words).
- **Line status changed**: a line is disrupted, gets back to normal, or
  receives a notice. Example: "if the Gawler line has a notice, send me a
  message". As long as the feed marks its alerts with an unknown effect (the
  case in December 2026), a line never becomes `Disrupted`: base your scenes
  on `Notice`, whose message carries the alert title.

**Actions:**

- **Read the next departures**: e.g. a message every morning "Your 281 comes
  in {{minutes}} minutes ({{timing}})". It gives the first departure even when it is only
  scheduled: **Tracked live** and **Tracked or scheduled** say so, **Following one tracked
  live** says it for the one after. When the stop is no longer served, or its number is
  not one of the network, the action still succeeds: the **Departure board** (`summary`)
  reads "Stop no longer served" or "Unknown stop: check its number", and the numbers
  (`minutes`, `following_minutes`, `count`) are **empty**. `count` is 0 only when no
  departure is coming, neither tracked nor scheduled. When the departures are unknown, or
  the list may miss the route asked for, the action fails and gives no value. In all
  these cases the condition "`count` = 0" is false.
- **Read a line status**: returns the status, the alert message and `normal`
  (true or false).

## Troubleshooting

| Message or symptom                                                               | What to do                                                                                                                                                                               |
| -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "set the address of your house"                                                  | _Settings → Houses_: place the house on the map, then save the configuration of the integration again.                                                                                   |
| "Gladys did not share the location of your house"                                | Reinstall the integration and accept the location access, or type stop numbers.                                                                                                          |
| Nothing in the Discover tab                                                      | Read the message of the configuration page: it says what is missing.                                                                                                                     |
| "Unknown stop: check its number", "Stop … is not in the Adelaide GTFS stop list" | Check the 5-digit number on the sign. A brand new stop comes with the next version of the integration.                                                                                   |
| "Adelaide GTFS did not answer well lately: next try in …"                        | Nothing to do: the integration tries again by itself at that time; the stops show the timetable meanwhile, the lines `Unknown`.                                                          |
| A stop stays at 999                                                              | No departure in the next 16 hours, neither tracked nor scheduled, or a route filter matching no route of the stop.                                                                       |
| "Stop no longer served"                                                          | The operator removed, moved or suspended this stop. Choose another one with "Find a stop"; the device works again by itself if the stop is served again.                                 |
| "Timetable unavailable"                                                          | Transitous does not know this stop for now, and no tracked vehicle is coming. Nothing to do: it is asked again every half hour.                                                          |
| "(incomplete list)", "The timetable service (Transitous) is not answering"       | Nothing to do: the tracked vehicles still show, and the timetable is asked again.                                                                                                        |
| "(real time unavailable)"                                                        | Nothing to do: the stops show the timetable (**~**) until the real time comes back.                                                                                                      |
| The "Departure approaching" scene does not start                                 | The vehicle was not tracked live (**~**): use "Departure approaching (choice)" and choose "Also scheduled, not tracked".                                                                 |
| Lines `Unknown` early on the first Sunday of April                               | Nothing to do: during the repeated hour (02:00 to 03:00, end of daylight saving) the alerts cannot be told apart from a feed stuck an hour ago, so the lines stay `Unknown` until 03:00. |

## Privacy, data and licences

- The house location is only used to look the nearby stops up, in the stop
  list shipped with the integration: it is sent nowhere.
- Data: Adelaide Metro, Department for Infrastructure and Transport,
  Government of South Australia — the static GTFS (the stop list, updated with
  every version), the GTFS-Realtime trip updates and service alerts
  ([gtfs.adelaidemetro.com.au](https://gtfs.adelaidemetro.com.au/)), published
  on [data.sa.gov.au](https://data.sa.gov.au/data/dataset/https-gtfs-adelaidemetro-com-au)
  under the Creative Commons Attribution 4.0 licence
  ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)). Changes: the
  stop list keeps the stop numbers, names and positions only, and leaves out
  the stops served only by the regional coaches; the alert bodies are read
  from HTML to plain text. The data comes "as is", without any guarantee.
- Adelaide Metro and its logo are or may be trademarks of the Government of South
  Australia; this integration is unofficial, not affiliated with nor endorsed
  by it, and uses no logo.
- Timetable, directions and stop descriptions:
  [Transitous](https://transitous.org/sources/), a free community service, from the same
  data.
- Integration code: Apache 2.0 licence.
