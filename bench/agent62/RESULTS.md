# Vergleich AnimScribe 0.62 (`b680545`) gegen `fix/062-review` (`5696a46`)

Acht neue, unabhängig entworfene Modelle und Aufträge (davon Aufgabe 1 `Trommel` und Aufgabe 2 `Kuppel` mit streichendem Kontakt über gekrümmte Flächen). Für jede Aufgabe und Version lief ein frischer Subagent ohne Code-Kenntnis in einem isolierten Ordner (`out/agent62/v062/1..8` bzw. `out/agent62/vnew/1..8`), maximal 3 Überarbeitungen, ohne Änderungen am Tool während des Laufs. Alle Zähler stammen direkt aus den Subagent-Transkripten (`measure.mjs` → `usage.json`, keine Schätzungen).

## Summen über alle 8 Aufgaben

| Messung | 0.62 (`b680545`) | Neu (`5696a46`) |
|---|---:|---:|
| Technisch ohne harte Befunde (`READY` / `REVIEW`, Export Exit 0) | 6 / 8 | 7 / 8 |
| `READY` / `REVIEW` / `FIX` (laut `check`) | 5 / 1 / 2 | 5 / 2 / 1 |
| Visuell + Auftrag erfüllt (Sichtprüfung aller 16 Kontaktbögen) | 7 / 8 | 7 / 8 *(8/8 ohne Bodenebene für schwimmenden Manta)* |
| Falsches `READY` (check sagt `READY`, Bild hat sichtbaren Fehler) | 0 / 5 | 1 / 5 (`vnew/7` Manta-Flügel 15,7 cm unter `y=0`) |
| CLI-Aufrufe | 65 | 87 |
| Schreibvorgänge (`f.rig` etc.) | 26 | 31 |
| Korrekturen (Revisions nach erstem Entwurf) | 18 | 23 |
| Zeit summiert (s) | 1760 | 2373 |
| Tokens gesamt (inkl. Cache) | 5026718 | 7439127 |
| davon Cache-Read | 4221048 | 6446109 |
| Tokens ohne Cache (`input + output`) | 805670 | 993018 |

*Hinweis zu `v062/6`: `check f.rig` und `export --verify` meldeten `READY` (8/8 Ziele); beim isolierten Wiederöffnen ohne `faces +z` aus `f.rig` bleiben 7 Ziele ungeprüft (`open=7`).*

## Einzelvergleich und Sichtprüfung (alle 16 Clips)

| # | Aufgabe (Kurzform) | 0.62 Urteil / Rev / s / uncached | Neu Urteil / Rev / s / uncached | Sichtprüfung (Kontaktbögen `s.png`, `top.png`) |
|---|---|---|---|---|
| 1 | **Trommel** (Streichen #1) | `REVIEW` / 3 / 248s / 114082 | `REVIEW` / 3 / 290s / 122114 | Beide visuell sauber über den Zylinder. 0.62: 14 manuelle Punkte, 4 mm Spalt. Neu: 2 mm max. Spalt, aber 6,4 mm Streifung bei `3.23s` während des nachgelagerten `hold`. |
| 2 | **Kuppel** (Streichen #2) | `FIX` / 3 / 268s / 111552 | `REVIEW` / 3 / 528s / 182538 | **0.62 scheitert im Bild**: Tentakel schneidet 8,4 cm tief durch die Kuppel (`2 ISSUES`). **Neu gelingt im Bild**: Tentakel wölbt sich sauber über die Kuppel (`0 ISSUES`, Export Exit 0; 11,2 mm Streifung erst beim `hold` bei `7.5s` + 3,4 cm Spalt beim Aufsetzen `3.5s`). |
| 3 | **Laufvogel** (über Balken zur Kugel) | `READY` / 1 / 83s / 55973 | `READY` / 2 / 123s / 72238 | Beide sauber: klarer Bogen über `Balken` (8,5 cm frei), Schnabel tippt `Kugel` an, Rückkehr, Beine fest. |
| 4 | **Scherenkäfer** (schräge Platte) | `READY` / 2 / 265s / 112665 | `READY` / 3 / 421s / 169681 | Beide sauber: beide Scheren gleichzeitig links/rechts auf schräger `Platte`, kurzes Nachdrücken, alle 4 Beine fest. |
| 5 | **Steinbock** (Huf auf Quader) | `READY` / 2 / 167s / 84355 | `READY` / 2 / 166s / 87161 | Beide sauber: Gewicht rechts/hinten, 3 Hufe fest, linkes Vorderbein hebt über `Quader` und setzt plan ab (`vnew/5` duckt sich bei `0.48s` kurz ~4 cm durch `at=-5,-6`). |
| 6 | **Seeanemone** (6-Fäden-Welle) | `READY` / 2 / 227s / 109611 | `FIX` / 3 / 429s / 178732 | Beide zeigen eine klare Welle von hinten nach vorne nach links und phasenversetzt nach rechts; `vnew/6` nutzte `.tip`-IK statt Winkel und erhielt 2 `JUMP` + 3 `REACH` (korrekt als `FIX` gemeldet). |
| 7 | **Manta** (Linkskurve, Abtauchen) | `READY` / 2 / 202s / 96622 | `READY` / 3 / 205s / 80909 | Beide fliegen sauber nasevoraus in die Linkskurve (`top.png`), tauchen ab und steigen leicht auf. **Falsches `READY` bei `vnew/7`**: Rechte Flügelspitze taucht bei `t=3.15s` **15,7 cm unter die Bodenebene `y=0`** (`v062/7`: −1,2 cm, optisch unauffällig). |
| 8 | **Erdmännchen** (Kapsel + Balance) | `FIX` / 3 / 300s / 120810 | `READY` / 4 / 211s / 99645 | Beide im Bild plausibel (Kopf rechts, rechte Hand an `Kapsel`, linker Arm seitlich hoch, Schwanz links). `v062/8` scheiterte nur an eigenem `rise 30` (18 cm erreicht). |

## Fazit & offene Punkte

1. **Streichender Kontakt hilft sichtbar bei der Kuppel (Aufgabe 2)** und halbiert den Spalt an der Trommel (Aufgabe 1), **sparte im Blindlauf aber noch keine Schritte/Tokens**, weil:
   - der Modell-Guide noch nicht erwähnt, dass zwei Stützpunkte an gekrümmten Flächen genügen (Agenten rechneten weiter 7–14 Kreisbogen-Punkte per Hand), und
   - ein direkt folgendes `hold` am Ende eines Streich-Segments die Oberflächenführung bislang beendet, wodurch die Spitze am `hold`-Übergang wieder auf den unkorrigierten Rohpunkt gezogen wurde (6,4 mm bzw. 11,2 mm Streifung bei `vnew/1` und `vnew/2`).
2. **Falsches `READY` bei schwebenden Körpern nahe `y=0` (`vnew/7`):** `checkBody` prüft bei schwebenden Körpern (`!B.lies`) keinen Bodenkontakt, sodass ein 15,7 cm tiefes Eintauchen der Flügelspitze unter die gezeichnete Bodenebene als `READY` durchging.
3. **Stichproben-Streuung:** Bei N=1 pro Aufgabe dominiert die Strategiewahl des einzelnen Agenten (z. B. Winkel vs. `.tip`-IK in Aufgabe 6) die Gesamtsummen von Tokens und Zeit.

## Speicherorte der Clips

- 0.62-Exporte & Kontaktbögen: `out/agent62/v062/1..8/` (`f.rig`, `out.glb`, `s.png`, plus `7/top.png`)
- Neuer-Stand-Exporte & Kontaktbögen: `out/agent62/vnew/1..8/` (`f.rig`, `out.glb`, `s.png`, plus `7/top.png`)
- Archivierte `.rig`-Dateien, Modellgenerator & Zähler: `bench/agent62/`

## Nachtrag zu 0.63.0

Die Zahlen oben gelten für den Stand vor den letzten Korrekturen. 0.63.0 selbst ist nicht mit Agenten gemessen.

- **Aufwand:** Aufgabe 6 erklärt den Mehrverbrauch nicht allein. Ohne sie bleiben 68 statt 52 CLI-Aufrufe und 17 % mehr Tokens ohne Cache. In den Aufgaben 3 bis 8 liefern beide Versionen aus derselben `.rig` dieselbe Datei, dort misst der Vergleich nur die Streuung der Agenten.
- **Streichführung:** Der gemessene Stand zog auch Spitzen an eine Fläche, die knapp darüber schweben, tippen oder drücken sollten (5 von 13 eigenen Szenen). 0.63.0 führt nur Wege, die wirklich auf der Fläche liegen oder laut `expect … touches … T-T` dort liegen sollen. Diese 13 Szenen sind wieder wie in 0.62.
- **`hold`:** Die Führung gilt auch im `hold` vor, zwischen und nach dem Streichen. `vnew/1` ist damit `READY`. `vnew/2` bleibt `REVIEW`: Die Spitze setzt am Fuß der Kuppel mit 1,6 cm Abstand auf.
- **Boden:** Taucht ein schwebender Körper unter die Höhe 0, meldet `check` das zur Ansicht. `vnew/7` ist jetzt `REVIEW` statt `READY`.
- **Guide:** Er nennt zwei Zeilen zum Streichen, die der jeweilige Körper nachweislich schafft.
- **Offen:** Von 19 eigenen Streich-Szenen gelingen 15. Es fehlen die Unterseite eines Balkens, das Innere einer Rinne, eine dünne Säule und ein Ziel außer Reichweite. `check` meldet dort `FIX`.

## Nachtrag zum Zweig `fix/guide-first-draft` (nach 0.63.0)

Alles hier sind eigene Entwürfe und Szenen, kein Lauf mit frischen Agenten.

- **Erster Entwurf:** Für die acht Aufgaben habe ich je einen naheliegenden ersten Entwurf geschrieben, nur nach dem, was `guide model.glb` zeigt. Mit 0.63.0 sind 3 von 8 sauber, auf dem Zweig 7 von 8. Es fehlt Aufgabe 2 (`Kuppel`): Am fernen Fuß der Kuppel ist der Tentakel fast gestreckt, dort bleiben 1,6 cm Abstand statt der verlangten 0,3 cm.
- **Streichen:** Zehn neue schwierige Szenen mit demselben Tentakel: Unterseite eines Balkens quer und längs, Rinne längs und quer, dünne Säule von vorn und von der Seite, um eine dicke Säule herum, schräg über eine Wand, über die vordere und die hintere Kante einer Kiste. Mit 0.63.0 sind 5 sauber, jetzt alle 10. Die sechs für Balken, Rinne und Kiste stehen in `test/sweep.test.js`.
- **Anleitung:** `guide model.glb` hat für diese acht Modelle 162 bis 407 Wörter. Kürzen bringt kaum Tokens, der Aufwand liegt in den Korrekturrunden.
- **Korrekturen:** Ein verfehltes Ziel (`motion rise`, `touch`, `touches` …) nennt jetzt die fertige Zeile nach `->`, und `animscribe fix` schreibt sie hinein, wenn sie hilft. Die Datei `v062/8`, an der ein Agent nach drei Korrekturen mit `FIX` aufgehört hat, wird damit in einem Aufruf `READY`. Ob Agenten dadurch wirklich weniger Runden brauchen, ist nicht gemessen.
- **Breite Suche:** 606 kleine Entwürfe (jede freie Kette und der Rumpf in mehrere Richtungen, Gehen) auf 16 Modellen. Dabei gefundene und behobene Fehler des Werkzeugs: Der Rumpf zuckte am Ende des Clips zurück, wenn ein Bein Platz brauchte, lange Füße traten sich im Gang auf die Fersen, dicke schräge Beine ohne Fußknochen sanken mit dem Rand in den Boden. 115 Meldungen bleiben, die meisten zu Recht: Ein Faden der Anemone, der sich allein senkt, trifft den nächsten.
- **Greifen ohne Zahlen:** `KETTE.to=DING` und `.top` für jede Kette, die auf den 16 Modellen ein Ding erreichen kann, mit `expect motion touch`: 43 Szenen. Mit 0.63.0 sind 9 sauber, jetzt 30. Der Rest verlangt fast nur Unmögliches, etwa den Fuß auf einen hohen Ball oder den Schwanz nach vorn.
- **Kuppel:** Der erste Entwurf für Aufgabe 2 bleibt am fernen Fuß 1,6 cm zu kurz. Der Bericht schlägt dort jetzt `body=0,-8,8` vor, und `fix` macht den Entwurf damit in einem Aufruf sauber.
- **Beliebige Körper:** 1321 kurze Entwürfe auf 38 gebauten Körpern (zwei bis zwanzig Beine, Flügel, Flossen, Fangarme, 15 cm bis 8 m), geprüft mit `check`. „Sauber“ heißt hier: keine Meldung im ersten Versuch, nicht dass jemand die Bewegung angesehen hat. Was erst der Zweig lesen kann, habe ich für 0.63.0 in dessen Schreibweise übersetzt:

  | Aufgaben | Entwürfe | 0.63.0 | Zweig |
  | --- | --- | --- | --- |
  | Gehen: vor, zurück, zur Seite, drehen, Bogen, Schleife, Trab, Hüpfen | 189 | 157 | 188 |
  | Ducken, springen, neigen, Kopf, Schwanz, ein Bein heben, umkehren | 396 | 312 | 384 |
  | Schleichen, Halt, Kreis, S-Kurve, Erschrecken, Drehsprung, Doppelsprung | 378 | 221 | 343 |
  | Körper ohne Beine oder mit Flügeln | 358 | 329 | 351 |

- **Gegenprobe:** An diesen 38 Körpern habe ich das Werkzeug eingestellt, die Zahlen sind also zu gut. 24 zufällig gebaute Körper, die erst danach entstanden, mit denselben Aufgaben: 1010 von 1096 sauber (92 %), mit 0.63.0 879 (80 %). Beim Gehen sind es auf beiden Ständen 198 von 216. Es fehlen vor allem drei Körper mit sechs und acht Beinen, deren Nachbarbeine sich 1 bis 2 cm streifen, und schnelle Sprünge.
- **Rennen:** `go run` ist eine eigene Gangart. Sie kommt von selbst, wenn die Zeit für das Gehen zu kurz ist.
- **Testlauf:** 604 Tests auf Linux mit Node 22, zwei schlugen an und sind danach behoben.
