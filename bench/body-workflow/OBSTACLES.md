# Ausweichen zwischen vorgegebenen Posen

Ausgangspunkt ist c41a8ad auf `astra/body-workflow-058`. Die zehn Bewegungen und Hindernisse wurden vor der Implementierung festgelegt (19ddd5b). Alle zehn meldeten HIT. Hinzu kamen je zwei seitlich um 30 % der Blockbreite verschobene Varianten. Das sind gezielte Entwicklungstests mit synthetischen Modellen. Die Quote lässt sich nicht auf beliebige Produktionen übertragen.

## Ergebnisse

Alle 465 Softwaretests bestanden, darunter 13 neue Regressionstests. Alle vier Clips von `examples/pick_up.rig` blieben ohne Befund. [Einzelmessungen](obstacle-results.jsonl)

![Greifenflügel vor und nach der Ausweichplanung](griffin-wing.png)

| Körper | Bewegte Kette | Fälle ohne eingedrungenen Hautpunkt nach GLB-Export |
|---|---|---:|
| Greif | Flügel und Schwanz | 6/6 |
| Hüpfer | Flosse und Schwanz | 6/6 |
| Spinne | Vorderbein und als Arm eingesetztes Bein | 6/6 |
| Achtarm | Tentakel | 3/3 |
| Laufroboter | Kopf | 2/3 |
| Taster auf Sockel | Wirbelsäulenkette | 3/3 |
| Hundertfüßer | Vorderbein | 3/3 |

Ohne Planung dringt in allen 30 Szenen mindestens ein Hautpunkt in den Block ein. Die größte Eindringtiefe über alle Szenen beträgt 108,114 mm. Mit Planung sind alle zehn zentralen und 19 der 20 versetzten Fälle frei von gemessenen Überschneidungen. Der Vergleich prüft alle gewichteten Hautpunkte in jedem der 211 Bilder des 3,5-s-Clips vor und nach dem GLB-Export. Die Tiefen im Protokoll sind auf 0,001 mm gerundet. Dreiecksflächen und Zeitpunkte zwischen den Bildern werden nicht geprüft.

Der unveränderte Prüfer meldet vorher in 29 und danach in keiner Szene einen Fehler. Er lässt bereits in der Ruhehaltung eingedrungene Knochen aus. Beim Laufroboter mit Offset −0,3 steckt der Kopf bereits zu Beginn im Block. Seine größte gemessene Eindringtiefe bleibt 78,449 mm, nach GLB-Export 78,401 mm. Der Planer respektiert die vorgegebene Anfangspose.

## Funktionsweise und Grenzen

- Der Planer läuft standardmäßig bei aus Posen erzeugten allgemeinen Körpern mit Szenengeometrie. Bereits fertige importierte Clips bleiben unverändert.
- Pro Zeilenintervall sucht er in 5°-Schritten bis 45° in beiden Richtungen um drei Achsen. Die gesamte Kette schwenkt um ihren Ansatz. Eine gemeinsame Drehung erhält Längen und interne Gelenkwinkel. Bei bodennahen Beinen ist zusätzlich eine Drehung um die Achse von Beinansatz zu Fußspitze möglich.
- Der Solver prüft bis zu 48 Hautpunkte je Knochen näherungsweise in dessen lokalem Raum. Die unabhängige Messung im Benchmark verwendet alle gewichteten Punkte. Vorgaben, Standphasen und voll gewichtete Zielkontakte begrenzen die Ausweichbewegung. Der normale Prüfer bewertet die resultierende Bewegung einschließlich Körperkollisionen und Erwartungen. Bei neuen Problemen wird die ursprüngliche Bewegung beibehalten.
- Die Suche bearbeitet unverzweigte Endketten ohne explizite Rollenbindung. Körperwurzel, Dekorationen, Halteintervalle und Übergänge unter 0,25 s bleiben ausgenommen. Sie plant gegen feste Szenendinge. Ein eigenständiges Umplanen bei reinen Selbstkollisionen, bewegten Hindernissen oder eine Änderung des Gehwegs sind offen.

## Wiederholen

```sh
node bench/body-workflow/fixtures.mjs
node bench/body-workflow/obstacles.mjs > out/workflow/roundtrip.jsonl
node bench/body-workflow/obstacle-images.mjs
node --test test/body-obstacles.test.js test/body-workflow.test.js
node bin/animscribe.js check examples/pick_up.rig
node --test
```

Der Benchmark verwendet für die Referenz denselben Bewegungsablauf ohne Ausweichschritt. Die vorherige Tentakel-Sonderregel war in diesen Szenen ohne benanntes Oberseitenziel inaktiv. Die Bilder unter `out/workflow/obstacles` zeigen links die Referenz und rechts die geplante Version zum gleichen Zeitpunkt. Die beiden Ansichten sind schräg und von oben.
