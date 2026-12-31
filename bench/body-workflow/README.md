# Ungewöhnliche Körper in AnimScribe 0.58.0

Ausgangspunkt ist 829856c. Die beiden GLBs sind eigene unbewegte Testkörper aus dem vorhandenen Baukasten. Das Originalmodell des früheren Agentenlaufs lag nicht im Klon. Die Zeiten sind daher nur innerhalb dieses Vergleichs aussagekräftig.

## Aufgaben und Korrekturen

1. [Dreibeiner mit Segel und Rüssel](fruit.rig). Zur Frucht laufen, mit der Spitze 0,3 s die Oberseite berühren, dann hochheben. Ein schwerer und ein verspielter Clip. Der erste Check meldete in beiden Clips je einen JUMP und zusätzlich TIP JERK. `fix` verlängerte Play von 2,8 auf 3,2 s. Heavy blieb beim verifizierten Export fehlerhaft. Die empfohlene Verlängerung von 4 auf 4,6 s verschlechterte den Sprung von 15° auf 25°. Daraufhin habe ich die Endpose bei 4 s als Koordinate statt als Beugung eingegeben. Der Export bestand, bei Play blieb der Hinweis TIP JERK.
2. [Achtarm und Perle](pearl.rig). Den ersten Tentakel anheben, die Perle 0,3 s oben berühren und die Spitze wieder anheben. Der erste Check meldete MISS, HIT und REACH. `fix` fand keine Verbesserung. Der Export bestätigte die verfehlte Berührung und die Kollision. Eine seitliche Zwischenposition und ein numerisches Ziel reduzierten die Kontaktlücke von 14,4 auf 11,2 cm. Ein höheres Ziel mit seitlicher Endposition beseitigte HIT und REACH, ließ 8,5 cm Lücke. Ein niedrigeres, seitlich versetztes Ziel brachte REACH zurück und vergrößerte die Lücke auf 19,6 cm. Nach drei manuellen Runden blieb die Aufgabe ungelöst.

Die konkreten Ersetzungen stehen in [replay.mjs](replay.mjs). Kein Versuch ändert die Erwartungen. Die Wiedergabe ruft nur die fünf CLI-Befehle auf und wiederholt bei Fehlern die protokollierten Texteingaben.

## Änderungen und Grenzen

- Für benannte `.top`-Ziele bildet der Solver bei mindestens drei Gliedern einen Bogen in der Zielebene. So kippt die Biegung beim Wechsel zwischen Kontakt und freier Pose nicht mit der aktuellen Grundhaltung um. Für liegende Schlangen bleibt der bestehende Sonderfall vorrangig.
- Bodennahe Tentakel können während einer relativen Spitzenbewegung seitlich um das spätere Ziel schwenken. Die Suche vergleicht beide Seiten bis 35° in 5°-Schritten. Höhe und Zeilenzeitpunkte bleiben erhalten. Sie nutzt die Begrenzungsbox des Ziels und die Dicke an der Spitze. Das ist keine allgemeine Hindernisplanung für beliebige Netze oder andere Gliedmaßen. Intervalle unter 0,25 s und explizite Zielkontakte bleiben ausgenommen.
- Die Änderungen gelten standardmäßig. Prüfer und Toleranzen blieben unverändert. Ein unerreichbares Ziel wird im Negativtest weiterhin gemeldet. Die Versuche messen Kontakte und Bewegungsfehler, keine subjektive Animationsqualität.

## Nachstellen in PowerShell

```powershell
node bench/body-workflow/fixtures.mjs
git archive --format=zip -o out/workflow/base.zip 829856c bin src package.json guide GUIDE.md
Expand-Archive -LiteralPath out/workflow/base.zip -DestinationPath out/workflow/base -Force
node bench/body-workflow/replay.mjs out/workflow/base/bin/animscribe.js out/workflow/before.json
node bench/body-workflow/replay.mjs bin/animscribe.js out/workflow/after.json
node bin/animscribe.js check examples/pick_up.rig
node --test
```

Der zweite Lauf schreibt wieder die ursprünglichen Eingaben und ersetzt die GLBs im Ausgabeordner. Die JSON-Dateien enthalten je Aufruf Argumente, Laufzeit in Millisekunden, Exitcode und vollständige Ausgabe. Zum Export gehört immer `--keep --verify`.

## Messung

Drei gepaarte Wiederholungen, jeweils zuerst 829856c, dann 0f73193. Ein Schritt ist ein CLI-Aufruf. Die Laufzeit ist der Median der Summen je Durchlauf einschließlich Prozessstart, ohne Schreib- und Denkzeit des Agenten. Die Ausgabelänge zählt UTF-16-Codeeinheiten. Echte Token- und Guthabenzahlen waren nicht verfügbar.

| Aufgabe | Schritte vorher → jetzt | Zeit vorher → jetzt | Ausgabe vorher → jetzt | Befunde im ersten Check |
|---|---:|---:|---:|---:|
| Dreibeiner | 6 → 3 | 2,784 → 1,146 s | 6.180 → 1.889 | 2 → 0 |
| Achtarm | 7 → 3 | 3,452 → 1,112 s | 3.712 → 1.157 | 3 → 0 |
| Gesamt mit einmal guide body | 14 → 7 | 6,308 → 2,463 s | 18.791 → 11.945 | 5 → 0 |

Die drei Gesamtzeiten betrugen vorher 6,925 / 6,201 / 6,308 s und danach 2,480 / 2,283 / 2,463 s. Die Zahl der Aufrufe mit Exitcode 2 sank von zehn auf null. Wiederholte Meldungen zählen dabei mehrfach. Die fünf Befunde der ersten Checks zählen nur die vom Tool als ISSUE gewerteten Probleme. Die zusätzlichen TIP-JERK-Hinweise des Dreibeiners verschwanden ebenfalls.

Nachher genügten je Aufgabe `pose`, `check` und `export`. Alle sechs Erwartungen bestanden auch beim erneuten Öffnen der drei exportierten Clips. Größte gemessene Abweichung im GLB war 1,493 mm. Alle 452 Tests einschließlich der drei neuen Tests bestanden. `examples/pick_up.rig` meldete für alle vier Clips OK. Diese Stichprobe erlaubt keine Aussage über beliebige fremde Skelette.
