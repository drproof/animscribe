# Belastungstest für freie Gliedmaßen

AnimScribe 0.58.0, Benchmark fc0913e, Seed 58173. Aus dem Repo starten.

```sh
node bench/body-workflow/stress.mjs 1000 58173 11
node bench/body-workflow/stress-report.mjs out/workflow/stress-58173-1000.jsonl
node bench/body-workflow/stress.mjs replay=4 58173
node bench/body-workflow/stress.mjs replay=75 58173
node --test test/body-stress.test.js
```

Argumente sind Anzahl, Seed und Workerzahl. Die ID beginnt bei 0. Replay schreibt model.glb, stress.rig und motion.glb nach out/workflow/replay-SEED-ID. Die JSONL-Datei enthält auch sämtliche Meldungen und Tiefen in Metern.

## Nachgeben beim Gehen

Die 1000 Szenen von Seed 58173 enthalten keinen Gang und bleiben unverändert (918, jede Szene gleich), die von Seed 904271 auch (921).

- **Bein gegen Nachbar am selben Knochen** (`src/any/yield.js`): Gerät ein Knie beim Ausschreiten in den Ansatz von Rüssel, Hals oder Schwanz, hebt sich der Körper und neigt sich weg, in jedem Bild nur so weit, wie es dort nötig ist. `check` nennt Höhe und Zeit (`makes room for …`). `HIT` lässt solche Nachbarn aus.
- **Verlangter Abstand** (`src/any/clear.js`): `expect A clear B 2cm` wird nicht nur gemessen. Freie Ketten drehen sich dafür um ihre Wurzel, am selben Knochen gibt der Körper nach.
- **Hindernisse am Weg**: Die globale Suche läuft jetzt auch in Clips mit `at`. In 90 zufälligen Szenen (Dreibein läuft an einem Kasten vorbei) bleiben 81 ohne Befund, vorher 67, mit 0.58.0 61. Keine geht verloren.
- **`KETTE.to=Ding`**: Die Spitze hielt die halbe Hautdicke Abstand, beim Dreibein knapp 2 cm. Jetzt ist es ein Viertel.
- **`still last S`**: Nachschwingen, Wellen und Nachziehen enden vor der verlangten Ruhe.

## Ausweichen mit weichem Ein- und Ausblenden

Stand nach bf3eca5. Gleiche Seeds, gleiche Prüfschwellen, gleiche Szenen und Erfolgsregeln. Die Läufe auf bf3eca5 wurden vorher nachgerechnet: Seed 58173 vollständig mit demselben Ergebnis je Szene, Seed 904271 in den ersten 200 Szenen.

| Gruppe | bf3eca5, 58173 | jetzt, 58173 | bf3eca5, 904271 | jetzt, 904271 |
|---|---:|---:|---:|---:|
| Hindernisse | 647/700 | 665/700 | 659/700 | 665/700 |
| Seitenwechsel | 139/150 | 139/150 | 143/150 | 143/150 |
| Kombination | 114/150 | 114/150 | 113/150 | 113/150 |
| Gesamt | 900 | 918 | 915 | 921 |

Auf beiden Seeds geht kein früherer Erfolg verloren. Seed 904271 diente nicht zur Entwicklung.

- **Zeitlicher Verlauf** (`src/any/fade.js`): Körperversatz und Ausweichdrehungen gelten ganz, wo es klemmt, und kommen und gehen davor und danach weich. Die Dauer richtet sich nach dem Weg, langsame Charaktere bekommen mehr Zeit. Solange ein Fuß steht oder eine Spitze etwas berührt, ändert sich nichts. Fehlt am Anfang oder Ende die Zeit, gilt der Versatz bis dorthin. Findet sich so keine Lösung, gilt er wie bisher im ganzen Clip.
- **Startpose**: In den ersten 280 Szenen von Seed 58173 bleibt die Startpose in 185 von 187 gelösten Fällen, in denen sie frei war. In den beiden anderen klemmt es schon nach 0,15 s. Größte zusätzliche Beschleunigung des Rumpfs 2,2 m/s². Messung: `node bench/body-workflow/ease.mjs 280 58173 4`.
- **Boden**: Die globale Suche verwirft Beine, die tiefer als vorher in den Boden gehen. Vorher fiel das erst dem Prüfer auf, und die Suche brach nach vier Versuchen ab. Der Tausendfüßer profitiert davon am meisten.
- **Beide Biegeseiten**: Die Paarplanung sprang nach einer blockierten Biegung zum nächsten Winkel und probierte die Gegenseite nie.
- **Gewollte Berührung**: `KETTE.to=Ding` und `expect KETTE.tip touches Ding` machen das Ding für diese Kette bis zur Toleranz des Prüfers zu keinem Hindernis. Was unter den Füßen liegt, ist auch keins.
- **Loslassen**: Der Bogen für `.top` galt in einem Bild und im nächsten nicht mehr. Ein langer Rüssel klappte dabei bis 162° in einem Bild um. Der Bogen läuft jetzt mit dem Abstand zum Ding aus.
- **Tempo**: Jeder Entwurf wird einmal geprüft, `check` nutzt den Bericht aus der Planung. Abstände zwischen Hautpunkten überspringen Knochen, die zu weit weg sind. Über 60 Szenen kostet ein `check` ohne Prozessstart im Median 130 ms (829856c 93 ms ohne Planung, bf3eca5 190 ms).

Offen bleiben die Kombinationen und Ziele, die knapp außer Reichweite liegen. Der Rumpf bekommt weiterhin eine Richtung je Clip, keine Bahn und keine Gleichgewichtsregelung. Ein Fünftel der gelösten Szenen mit Umweg, 356 aus beiden Seeds, bestand checkBody auch nach dem Export. Alle 486 Tests bestanden.

## Globale Planung mit Körperversatz

Solver a28bbb7 und Tests 9ec7a05. Referenz 1e1c70a. Beide Läufe nutzen unveränderte Prüfschwellen, Generatoren und Erfolgsregeln. Seed 904271 wurde vorab gewählt und erst nach Abschluss der Entwicklung ausgeführt. Er variiert die Zufallsparameter innerhalb derselben Anatomie- und Bewegungsfamilien. Die Übertragbarkeit auf unbekannte Rigs ist damit offen.

| Gruppe | Vorher 58173 | Jetzt 58173 | Neu 904271 |
|---|---:|---:|---:|
| Hindernisse | 592/700 | 647/700 | 659/700 |
| Seitenwechsel | 136/150 | 139/150 | 143/150 |
| Kombination | 84/150 | 114/150 | 113/150 |
| Gesamt | 81,2 % | 90,0 % | 91,5 % |
| Davon erfolgreich bei blockierten Schlüsselposen | 214/377 | 293/377 | 333/407 |

Beim Vergleich von 58173 stimmen die ungeplanten Ergebnisse für alle IDs überein. 88 zusätzliche Fälle bestehen, kein früherer Erfolg geht verloren. Beide Läufe endeten ohne Laufzeitfehler. Bei 22 bzw. 23 Clips meldet der interne Prüfer keine Probleme, die geometrische Zusatzmessung findet dennoch eine Überlappung. Diese Fälle zählen als Fehlschläge. Das Vorderbein des Tausendfüßers besteht nur 38 bzw. 40 von je 70 Fällen.

Die Suche probiert zuerst alternative Gelenkstellungen am ursprünglichen Standort. Danach prüft sie bis zu 24 Körperversätze relativ zur Körpergröße. Für jeden Versatz passen sich die Standbeine per inverser Kinematik an ihre bisherigen Endpunkte an. Die Suche kombiniert die Biegeebenen mehrerer Zielketten und verwirft kollidierende Kombinationen. Vor der Übernahme prüft checkBody den gesamten Clip. Beispiel 79 mit Seed 58173 braucht etwa 4 cm seitlichen Versatz und 1,1 cm Absenkung. In Szene 4 genügt ein Ausweichen des Spinnenbeins.

Die Suche ist begrenzt und verwendet einen konstanten Zusatzversatz pro Clip. Sie berechnet keine dynamische Gleichgewichtsregelung. Explizite Standortvorgaben, benannte Objektkontakte und bewegte Hindernisse bleiben bei der bisherigen Planung. Die globale Stufe unterstützt unverzweigte Endketten. Die Quote bewertet die Bewegung vor dem Export. Sie ist kein visuelles Qualitätsurteil.

Bei 23 der 88 neuen Erfolge wurde der Körper versetzt, maximal um 11,27 cm. Die übrigen 65 gelangen am bisherigen Standort. Vor Export blieb die Abweichung der Fußspitzen gegenüber der ungeplanten Bahn über 88.446 Standproben unter 10⁻¹² m. Alle 88 erneut eingelesenen GLB-Dateien bestanden checkBody. Die zusätzliche geometrische Messung wurde auf den internen Clips durchgeführt. Alle 478 Tests bestanden, ebenso die vier Clips aus pick_up.rig.

Für den direkten Vergleich zuvor die Ergebnisdatei des Laufs auf 1e1c70a als out/workflow/paired-58173.jsonl sichern.

```sh
node bench/body-workflow/stress.mjs 1000 58173 11
node bench/body-workflow/stress.mjs 1000 904271 11
node bench/body-workflow/compare-stress.mjs out/workflow/paired-58173.jsonl out/workflow/stress-58173-1000.jsonl
node bench/body-workflow/audit-global.mjs out/workflow/paired-58173.jsonl out/workflow/stress-58173-1000.jsonl
node --test test/body-global.test.js
```

## Schlüsselposen und kooperative Planung

Stand 0e53e44 gegen 6f88b1a. Gleicher Seed 58173, gleiche 1000 IDs. Die Messwerte und Meldungen ohne Planung sind für jede ID identisch. Der Generator, die Bewertung und die Prüfschwellen blieben unverändert. Die Kapselgeometrie des Prüfers wird jetzt auch vom Planer verwendet.

| Gruppe | Vorher sauber | Jetzt sauber | Quote | Zusätzlich |
|---|---:|---:|---:|---:|
| Hindernisse | 527 | 592/700 | 84,6 % | 65 |
| Seitenwechsel | 28 | 136/150 | 90,7 % | 108 |
| Kombination | 4 | 84/150 | 56,0 % | 80 |
| Gesamt | 559 | 812/1000 | 81,2 % | 253 |

Alle 559 früheren Erfolge bleiben erhalten. Bei ursprünglich blockierten Schlüsselposen bestehen 214/377, bei freien 598/623. Von 239 bereits im ersten Frame blockierten Szenen bestehen 109. Insgesamt sind 824 ohne gemessene Kollision. Zwölf davon scheitern an weiteren Befunden. 46 Clips mit leerer Prüfausgabe verfehlen die geometrische Zusatzprüfung und zählen als Fehlschläge.

Die Planung sucht für zwei kollidierende, zielgeführte Ketten mit mindestens drei Gliedern gegenläufige Biegungen in vertikalen Ebenen. Bei vollem Kontakt bleibt die erreichte Spitze erhalten. Pro Kette wird höchstens ein Partner gewählt. Ein gestütztes Bein nimmt an dieser Paarplanung nicht teil. Bei Hindernissen kann eine zusammenhängende Drehung über mehrere Posen hinweg den Ansatz entlasten. Eine Drehung um die Verbindung von Ansatz und Spitze lässt den Kontaktpunkt stehen. Ein ausdrücklich in eine Wand gesetztes Ende bleibt ein Zielkonflikt.

Szenen 14 und 75 sind nun sauber, ebenso die Kombination in Szene 18. Szene 4 bleibt ein vom Prüfer übersehener Treffer. In Szene 79 steigt die maximale gemessene Überschneidung von 74,14 auf 75,48 mm. Der alte Umweg blieb laut Zusatzmessung fehlerhaft. Jetzt wird auf die Ausgangsbewegung zurückgefallen und der Prüfer meldet beide Treffer. Dies ist der einzige Anstieg über 1 mm.

Die Quote misst die Geometrie und die Prüfbefunde auf dieser Testpopulation. Sie bewertet weder die Wirkung der geänderten Posen noch die Übertragbarkeit auf andere Seeds. Vor allem bei den Beinen des Tausendfüßers (32/70) und kombinierten Hindernissen besteht weiterer Bedarf.

Für den Vergleich den ersten Lauf auf 6f88b1a erzeugen und seine JSONL-Datei als original-58173.jsonl sichern. Dann auf dem neuen Stand den oben angegebenen Lauf wiederholen.

```sh
node bench/body-workflow/compare-stress.mjs out/workflow/original-58173.jsonl out/workflow/stress-58173-1000.jsonl
node --test test/body-cooperate.test.js
node bench/body-workflow/stress.mjs replay=18 58173
node bench/body-workflow/stress.mjs replay=79 58173
```

Ab 220517c bleiben Ketten mit benanntem Objektkontakt bei ihrer eigenen Oberflächenplanung. Die zusätzliche Paar- und Schlüsselposenkorrektur überspringt diese Ketten für den Clip. Eine Kontrolle der 1000 geparsten Szenen ergab keine benannten Objektkontakte. Der volle Testlauf auf 220517c bestand alle 475 Tests einschließlich der sechs neuen Fälle.

## Historisches Ergebnis vor der Korrektur (6f88b1a)

| Gruppe | Szenen | sauber ohne Planung | sauber mit Planung | Quote | schon in Startpose blockiert | mindestens eine Schlüsselpose blockiert |
|---|---:|---:|---:|---:|---:|---:|
| Hindernisse | 700 | 6 | 527 | 75,3 % | 110 | 153 |
| Seitenwechsel | 150 | 28 | 28 | 18,7 % | 0 | 82 |
| Kombination | 150 | 0 | 4 | 2,7 % | 129 | 142 |
| Gesamt | 1000 | 34 | 559 | 55,9 % | 239 | 377 |

Keine Laufzeitfehler. 525 zusätzlich erfolgreiche Szenen, kein zuvor sauberer Fall verloren. 561 ohne gemessene Kollision, davon zwei mit REACH. Bei 108 der 667 von check akzeptierten Clips schlägt die Zusatzmessung an, bei 90 um mehr als 1 cm. Unterschiedliche Toleranzen, Startüberlappungen und das Kapselmodell sind bei der Interpretation zu berücksichtigen.

Die 377 Szenen mit gemessener Überlappung an Schlüsselposen bleiben sämtlich blockiert. Von den übrigen 623 bestehen 559 (89,7 %). Davon waren 34 bereits sauber. Selbst perfekte Übergänge allein würden bei unveränderten Schlüsselposen höchstens 62,3 % insgesamt ermöglichen. Für 80 % fehlen 241 Erfolge, davon mindestens 177 mit blockierten Posen.

## Aufbau und Grenzen

700 Szenen variieren zehn Bewegungen an sieben Körpervorlagen mit unterschiedlichen Proportionen, Bewegungsweiten, Zeiten und ein bis drei zufällig dimensionierten und versetzten Quadern nahe der Bewegungsbahn. 300 weitere verwenden einen radialen Körper mit 3 bis 9 Beinen und zwei Ketten aus 5 bis 8 Gliedern mit variabler Dicke und Spreizung. Die Spitzen wechseln die Seite in verschiedenen Höhen. Vor Planung überschneiden sich die Kapseln dieser Ketten in 248 der 300 Szenen. Bei 150 kommt ein Quader dazu. Die Verteilung ist gezielt schwierig und keine Schätzung für beliebige Nutzerclips. Insbesondere trifft der Quader in 129 Mischfällen bereits die Ausgangspose.

Vergleich mit deaktivierter Umwegplanung im selben Bewegungssystem. Ohne Umweg wird das identische Resultat wiederverwendet. Sauber bedeutet keine checkBody-Probleme und keine Zusatzüberlappung über 0,001 mm. Pro Frame werden alle verformten Hautpunkte gegen alle Quader geprüft, beim Seitenwechsel zusätzlich der kleinste Segmentabstand beider Ketten gegen ihren Durchmesser. Schlüsselposen werden am nächstgelegenen Frame gemessen. Die Zusatzprüfung erfasst weder alle Dreiecksschnitte noch Zwischenzeiten. Kapseln sind eine Näherung, für andere Körperpaare gilt die bestehende Prüfung. Bewertet werden die internen Clips vor Export, keine visuelle Qualität.

## Beispiele und nächste Schritte

- ID 4, Spinnenbein. check bleibt leer. Die Haut steckt anfangs 5,6 mm und später bis zu 42,1 mm im Hindernis. Startüberlappungen und deren Zunahme getrennt melden.
- ID 75, acht Beine. Freie Schlüsselposen, beim Seitenwechsel 18,6 mm Überlappung. HIT erkennt sie, es entsteht kein Umweg. Für beide Ketten gemeinsam zeitversetzte und räumlich getrennte Bahnen suchen.
- Zuerst vor der Bahnplanung blockierte Posen erkennen. Bei frei veränderbaren Posen kleine Korrekturen an Basis und Gelenken suchen. Bei fixierten Zielen den Konflikt mit Zeitpunkt und betroffenen Teilen melden. Für künftige Vergleiche diesen Seed beibehalten und eine zweite Population mit garantiert freien Schlüsselposen getrennt auswerten.

