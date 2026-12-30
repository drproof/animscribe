# Universal-Benchmark 2

## Räumliche Arbeitsraumanalyse

```sh
node bench/thousand.mjs --workspace > workspace.jsonl
node bench/thousand-summary.mjs workspace.jsonl > workspace-summary.json
node bench/thousand.mjs --workspace --holdout > workspace-holdout.jsonl
node bench/thousand-summary.mjs workspace-holdout.jsonl > holdout-summary.json
node bench/thousand.mjs --case 800 --workspace
node bench/thousand.mjs --rig 800 --workspace > radial800.rig
node bin/animscribe.js build radial800.rig --verify -o .
node --test test/workspace.test.js
```

Der Modus ergänzt die bisherige Eingabe um `workspace 1`. Ohne den Schalter bleibt die ursprüngliche Lösung aktiv. Die Vergleichsgruppe verwendet weiterhin Seed 38171. Die neue Gruppe verwendet den vorab festgelegten Seed 27012027 und dieselben zehn Familien. Zum Reproduzieren einer einzelnen neuen Kreatur auch bei --case und --rig den Schalter --holdout ergänzen. Die ID ist nur innerhalb einer Population eindeutig.

Der Planer prüft zuerst den gewohnten Gang. Bei HIT, JUMP oder REACH bewertet er pro Fuß bis zu 35 horizontale Versätze an jeweils sechs Positionen in Stand und Schwung. Die Summe der Gliedlängen und die Länge des längsten Glieds begrenzen die grobe Reichweite. Bei parallelen Kniescharnieren hinter einem vertikalen Drehgelenk kommt eine Untergrenze für den horizontalen Abstand dazu. Für Kollisionen nahe einer Kante eines quaderförmigen Rumpfteils sind zwei zusätzliche Ausweichrichtungen vorgesehen. Bei stark längs ausgerichteten Beinen kann die Schrittfolge ab sechs Füßen dem Winkel um den Rumpf folgen.

Die erste von maximal sechs durchgerechneten Varianten ohne Quellprobleme gewinnt. Bleiben alle fehlerhaft, bleibt der ursprüngliche Gang mit seinen Meldungen erhalten. Die Fußhöhe kann auf 40 bis 70 Prozent sinken. Länge und Dauer des Schritts bleiben erhalten. Die Auswahl nutzt die Quellprüfung. Stützfläche, Versatz und GLB-Vergleich werden im Benchmark zusätzlich ausgewertet. Das ist eine Näherung für Gehen auf ebenem Boden. Sie berechnet keinen vollständigen Gelenkraum und berücksichtigt keine Hindernisse in der Umgebung.

## Zyklische IK

Über dieselben 1.000 IDs stieg both von 786 auf 958 und strict von 774 auf 946. Alle 178 LOOP-Meldungen verschwanden, sechs dieser Körper behalten Kollisionen. Keine neuen Problemtypen oder betroffenen Teile. Alle 1.000 GLB-Vergleiche bestanden. Bei den 200 direkt verglichenen Körpern sank der größte Nahtfehler von 13,964° auf 0,0014° und von 65,211 auf 0,011 mm. Die Fußposition änderte sich höchstens um 0,0132 mm, die Kontaktphasen blieben gleich. Das sind Messwerte an den Abtastzeitpunkten des Generators.

```sh
node bench/thousand.mjs > cyclic.jsonl
node bench/thousand-summary.mjs cyclic.jsonl > cyclic-summary.json
node bench/cyclic-check.mjs > cyclic-check.json
node --test test/cyclic.test.js
```

Der Generator bleibt unverändert. Der Paarvergleich löst IDs 400–499 und 900–999 jeweils mit und ohne zyklische Korrektur. Er misst die größte Differenz der Weltpositionen und Drehungen zwischen erstem und letztem Bild sowie die maximale Änderung der Fußposition über alle Bilder. Die Testclips laufen auf der Stelle. Bei travel muss die Vorwärtsbewegung erhalten bleiben.

Bei reinen continuous-Marschschleifen mit mehr als drei Scharnieren pro betroffener Kette und ohne Richtungsziel berechnet ein Vorlauf die Gelenkwinkel. Der Solver verteilt die Drift über die Periode und glättet die Startwerte in fünf Durchgängen mit beiden zeitlichen Nachbarn und einer schwachen Präferenz für die begrenzte Nullstellung. Danach löst er die IK für jedes Fußziel erneut. Die letzte Probe verwendet denselben Startwert wie die erste. Andere Tracks, gehaltene Objekte und weiche Ketten schließen diesen Vorlauf aus. Es gibt keine Garantie für Kollisionsfreiheit oder identische Geschwindigkeiten an der Naht.

## 1.000 Anatomien

Erster Lauf mit 49.651 Bewegungsbildern ohne doppeltes Loopende. 786 Fälle bestanden sowohl die bisherige Quellprüfung als auch die GLB-Prüfung. Das zusätzliche Kriterium strict schließt außerdem alle Überschneidungen der Ruhepose und Fußversatz über 1 cm pro Bild aus. Es verbleiben 774 Fälle. Eine Überschneidung in der Ruhepose kann bei Gelenken beabsichtigt sein.

178 Körper mit LOOP, 23 mit REACH, 19 mit HIT und 16 mit JUMP, teils mehrfach betroffen. Alle 100 gemischten Körper und 78 der 100 Körper mit zusätzlichen Knien zeigen eine offene Schleifennaht. Das ist der größte Hebel für die nächste Solver-Änderung.

```sh
node bench/thousand.mjs > anatomies.jsonl
node bench/thousand-summary.mjs anatomies.jsonl > summary.json
node bench/thousand.mjs --case 415
node bench/thousand.mjs --rig 415 > walker415.rig
node --test test/thousand.test.js
```

Je 100 deterministische Varianten pro Gruppe, IDs 0–999. Fünf Worker liefern JSON-Zeilen in variabler Reihenfolge. Die ID ordnet jede Zeile eindeutig einer Eingabe zu. Die Zusammenfassung prüft die Vollständigkeit. Ausführungsfehler werden mit Phase und ID protokolliert und setzen den Exitcode des Laufs auf 1. Bewegungsfehler zählen als Messergebnis.

| IDs | Körperbau |
|---|---|
| 0–99 | Paarweise angeordnete Beine, vier bis zehn |
| 100–199 | Fünf, sieben oder neun Beine |
| 200–299 | Versetzte Hüftansätze |
| 300–399 | Unterschiedliche Beinlängen durch größere Variation der Ausladung |
| 400–499 | Zusätzliches Scharnier je Bein |
| 500–599 | Nach außen und unten abgewinkelte Knie |
| 600–699 | Dreiteiliger, starr verbundener Rumpf |
| 700–799 | Zwei oder vier Arme und Schwanz |
| 800–899 | Beine rings um einen zylindrischen Rumpf |
| 900–999 | Gemischte Merkmale, unterschiedliche Gelenkzahlen am selben Körper |

Alle laufen einen Zyklus mit adaptive 1 dynamic 1 continuous 1. Geprüft wird das Gehen auf ebener Fläche. Arme und Schwanz folgen dem Rumpf passiv. Die Gruppen variieren auch Maße, Schrittlänge und Dauer. Das ist ein Belastungstest, kein kontrollierter Beweis für die Wirkung eines einzelnen Merkmals.

clean, outside und missing verwenden die Kriterien des 100er-Tests. Der Druckpunkt verwendet den Rumpfursprung als Näherung, ohne Massenverteilung der Gliedmaßen. restOverlap, abweichende Zahl der Landungen und Fußversatz über 1 cm pro Bild werden separat gezählt. faithful folgt dem 200er-GLB-Test einschließlich der Namen beanstandeter Teile. both zählt die Schnittmenge. Mit --case lassen sich geänderte Meldungen direkt vergleichen. Die Diagnosen können bei fast identischen Maxima unterschiedlich ausfallen.

## GLB-Exporttreue

```sh
node bench/roundtrip.mjs > roundtrip.json
node --test test/roundtrip.test.js
```

IDs 0 bis 199 mit adaptive 1 dynamic 1 continuous 1. Der Test erzeugt jede GLB im Speicher, öffnet die Bytes erneut und vergleicht alle benannten Knoten an den Zeitpunkten der Quellanimation, einschließlich Loopende. Exitcode 1 bei fehlenden Knoten, Ausführungsfehlern, mehr als 0,5 mm oder 0,05° maximaler Weltabweichung, geänderten Fußphasen oder unterschiedlichen Problemtypen und betroffenen Teilen. Die Grenzwerte sind lokale Qualitätsziele für diese Läufer. passed zählt originalgetreue Exporte, clean die erneut geöffneten Clips ohne Probleme. Geprüft wird mit AnimScribes eigenem Leser. Zwischenbilder und die Wiedergabe in einer externen Engine sind nicht abgedeckt.

Die GLB-Weltrotation enthält die Grundausrichtung des Bauteils. Der Prüfer entfernt sie rechts mit der inversen Quellrotation der Ruhepose, bevor er die Drehung mit der Bewegung in AnimScribe vergleicht oder Kollisionspunkte transformiert. Bei ID 63 sank so an der unveränderten alten Datei der gemeldete Winkel von 166,3° auf 0,114°. Alle drei scheinbaren Kollisionen entfielen.

Mit korrigiertem Leser und bisheriger Schlüsselreduktion (0,06°, 0,1 mm lokal) änderten 25 Dateien die Fußphasen. Maximale Weltfehler über alle 200 Körper waren 3,448 mm und 0,1273°. Die engeren lokalen Toleranzen für continuous 1 (0,001°, 0,002 mm) senkten sie auf 0,0465 mm und 0,00186°. Die Summe der Dateigrößen stieg von 120.703.752 auf 121.680.036 Bytes. 200 originalgetreue Exporte, 199 ohne Bewegungsproblem. Die Kollision bei ID 183 bleibt sichtbar.

## Kontinuierliche Bein-IK

```sh
node bench/universal.mjs --continuous > continuous.json
node bench/summary.mjs continuous.json
node --test test/continuous.test.js
node --input-type=module -e "import {generate} from './bench/population.mjs'; console.log(generate(63)+'1 continuous 1')" > walk63.rig
node bin/animscribe.js build walk63.rig --verify -o .
```

Der Vergleich verwendet für beide Varianten dieselben IDs 0 bis 99, mit adaptive 1 dynamic 1. Nur die zweite aktiviert continuous 1. Die Zusammenfassung liefert Exitcode 1 unter 80 sauberen Fällen. clean verlangt keine Probleme aus check, kein fehlendes Stützpolygon und keine Überschreitung der bisherigen Druckpunktgrenze. Hinweise zu Überlappungen der Ruhepose zählen wie bisher nicht zu den Bewegungsfehlern.

Die IK startet ab dem zweiten Bild mit den Gelenkwerten der vorigen Lösung. Die horizontale Schwungbahn schließt mit passender Geschwindigkeit und Beschleunigung an die Standphase an. Bei drei Scharnieren mit kugelförmiger Hüfte und Fuß begrenzt eine geometrische Abschätzung die Hubhöhe, wenn das Schienbein zur Hüfte zurückklappen könnte. Ab sechs Füßen laufen zwei zeitversetzte Schrittfolgen von vorn nach hinten. Der Planer trennt benachbarte Fußbahnen entlang der Laufrichtung um höchstens 12 % der Beinstandhöhe pro Fuß. Diese Näherungen zielen auf getrennte Beinachsen in zwei Reihen. Sie garantieren keine kollisionsfreie Ganzkörperbewegung.

Erster Vergleich mit je 4.796 Bildern. 46 auf 100 saubere Quellen, 49 auf 0 Körper mit JUMP, 36 auf 0 mit HIT. Mittlerer Spitzenversatz 2,087 auf 0,647 mm, bei ID 29 jedoch 0,003 auf 2,301 mm. Die mittlere horizontale Rumpfbeschleunigung steigt von 0,246 auf 0,272 m/s². Die Referenzwerte aller 100 Körper stimmen mit dem früheren dynamischen Lauf überein.

Zusätzliche Kontrolle mit anderen Proportionen derselben Familie, ohne Optimierung auf diese IDs.

```sh
node --input-type=module -e "import {generate,measure} from './bench/population.mjs';console.log(JSON.stringify(Array.from({length:100},(_,i)=>({id:i+100,...measure(generate(i+100)+'1 continuous 1')}))))" > holdout.json
```

99 von 100 sauber. ID 183 meldet eine Kollision oberer Beinsegmente. Beim separaten GLB-Test von ID 63 erkennt der Prüfer nach dem Öffnen drei HITs und 166,3° Rotationsabweichung trotz maximal 2,165 mm Positionsdifferenz. Ursache ungeklärt. Das Ergebnis bewertet die Quellanimation, keine Exporttreue oder visuelle Qualität.

## Aktive Gewichtskorrektur

```sh
node bench/universal.mjs --population > population.json
node bench/summary.mjs population.json
node --test test/dynamic.test.js
```

Ohne --population laufen nur die bisherigen 28 Clips. Mit dem Schalter enthält population zusätzlich 100 Paare aus demselben deterministischen Generator (ID 0 bis 99). Je 25 gespiegelte Läufer mit 4, 6, 8 und 10 Beinen variieren Höhe, Breite, Länge, Gelenkpositionen, Schrittlänge und Dauer. Ab ID 25 liegen die Beinansätze weiter vorn oder hinten. Es bleibt eine Familie mit identischer Gelenktopologie pro Bein. Die Messwerte sind Beobachtungen. Ein Ausführungsfehler setzt den Exitcode auf 1.

Einzelne Quelle rekonstruieren, hier ID 0 mit Korrektur. Für die Referenz 1 durch 0 ersetzen.

```sh
node --input-type=module -e "import {generate} from './bench/population.mjs'; console.log(generate(0)+1)" > walk.rig
```

Bei `march ... adaptive 1 dynamic 1` wird die bisherige Stützbahn als Sollwert für den Druckpunkt verwendet. Ein periodisches lineares inverses Pendel mit konstanter Rumpfhöhe ergibt die horizontale Rumpfbahn vor der IK. Der Filter sieht kommende Schritte voraus. Fußziele und vertikale Bewegung bleiben gleich. Ohne dynamic gilt der alte Pfad. Keine Rückkopplung für Stöße, keine Berechnung realer Segmentmassen.

Die Auswertung verwendet die gelösten Positionen ohne doppeltes Loopende. Kugelfüße mit 6 cm Radius zählen bis 7 cm Mittelpunktshöhe. outside zählt Bilder, in denen der geschätzte Druckpunkt (Rumpfposition minus aktuelle Höhe mal horizontale Beschleunigung geteilt durch 9,81) mindestens eine Kante des Stützpolygons um mehr als 1 cm überschreitet. missing zählt Bilder ohne messbares Polygon separat. accel ist der quadratische Mittelwert der horizontalen Rumpfbeschleunigung in m/s². slip ist der größte horizontale Versatz eines aufliegenden Fußes pro Bild in Metern nach Fahrtkompensation. Die Zusammenfassung ignoriert Änderungen bis 1 mm bzw. 0,001 m/s² beim Zählen besserer und schlechterer Fälle. Die Druckpunktschätzung teilt Modellannahmen mit dem Planer. Sie ersetzt weder Sichtprüfung noch unabhängige Physiksimulation.

Erster Lauf über 4.796 Bilder je Variante. outside sank von 414 auf 0, missing blieb 0. Bei 37 Körpern sank outside, davon 25 Vierbeiner, 8 Sechsbeiner, 3 Achtbeiner und 1 Zehnbeiner. Beide Varianten hatten 49 Körper mit JUMP und 36 mit HIT, zusammen 54 betroffene Körper. Separater GLB-Test von ID 0 mit build --verify meldete in beiden Varianten 161,4° Abweichung an lower0.l sowie HIT nach erneutem Öffnen. Ursache offen.

## Referenzclips

Aus dem Repository mit Node starten.

```sh
node bench/universal.mjs > report.json
node --test test/phases.test.js test/stop.test.js
node --test
```

Der Bericht enthält pro Fall und Clip einen Eintrag. Bei Ausführungsfehlern oder verletzten Erwartungen endet der Prozess mit Status 1. Für Vergleiche schema, id und clip verwenden. Die 5 Prüfungen testen einzelne Eigenschaften. Ein grünes Ergebnis garantiert keine gute Animation. Die 23 Beobachtungen mit pass=null zählen weder als Erfolg noch als Fehler.

| Fall | Geprüfte Eigenschaft |
|---|---|
| walk | Aufsetzen ohne BALANCE |
| lean | BALANCE beim Halten neben einem Fuß |
| gallop | mindestens vier Landungen, Balance in Bewegung ohne BALANCE |
| spider | sechs Maschinenfüße und mindestens sechs Landungen |
| import | mehr als vier Füße und Landungen an einer generierten GLB |
| slow, wolf, dragon, crane | Beobachtung, einschließlich aller gemeldeten Probleme |

Für slow wird die Clipdauer der Trace vor dem Lösen auf 1 s gesetzt. Die Warnung bleibt zu untersuchen. Für den Kran ist die Fußzahl null korrekt. Greifkontakt und Zielabweichung brauchen eigene Messgrößen. Der Benchmark prüft die Quelle, kein GLB-Roundtrip und keine Bildqualität.

## Kontakt und Balance

check und checkBody liefern phases mit feet (stance/swing je Fuß), support (phase ist die Zahl aufliegender Füße), events (touchdown/liftoff). Sekundenangaben sind inklusive Abtastzeitpunkte. Eine einzelne Probe ohne Fußkontakt belegt keine Flugphase. Intervalle an der Loopnaht bleiben geteilt, das doppelte Endbild zählt bei Ereignissen nur einmal. Keine erkannten Füße ergeben leere Listen. march verwendet die tiefsten Geometriepunkte relativ zur jeweiligen Ruhesohle mit 1 cm Toleranz.

Die Balance beurteilt weiterhin die eigene Regel von `check` und `checkBody`: Kurz vor und nach einem Flug und beim schnellen Laufen muss niemand über seinen Füßen stehen, ein langes Überhängen bleibt ein Befund. Die Fußphasen stehen nur in den Daten, der Bericht bekommt keine zusätzliche Zeile.
