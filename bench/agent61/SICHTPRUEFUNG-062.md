# Sichtprüfung des Stands auf 0.61

Nachgerechnet aus den Protokollen: 60 und 68 Aufrufe, 36687 und 38325 ungecachte Tokens, 381 und 400 Sekunden. Alle Zahlen stimmen. Alle 536 Tests von 8d02e40 bestehen auch unter Linux. Die zwölf Endfassungen passen im Bild zum Auftrag.

Zehn der zwölf Endfassungen ergeben mit 0.61 Byte für Byte dieselbe Datei und dasselbe Urteil. Unterschiede gibt es bei den Hämmern (10, andere Bewegung) und bei der Krone (11, anderes Urteil). Die Quote von 6 aus 12 misst also vor allem die Agenten, nicht die beiden Änderungen.

## Gegenprobe an anderen Körpern

| Prüfung | 0.61 | 8d02e40 | 0.62 |
|---|---|---|---|
| Zwei bis fünf Spitzen gleichzeitig auf einer ebenen Fläche, 5 Szenen | 4 auf einem Punkt und trotzdem READY, 1 FIX | getrennt, 5 READY | getrennt, 5 READY |
| Spitzen auf einer Kugel oder einem 6 cm breiten Knopf, 2 Szenen | ineinander, READY | FIX | FIX |
| Zweite Spitze setzt später auf | erste bleibt, beide auf einem Punkt | erste rutscht bis 30 cm | erste bleibt, zweite daneben |
| `legs planted` ohne Zeitfenster, 20 Körper mit je 4 Bewegungen | Fehlalarm bei 3 Körpern | keiner | keiner |
| `legs planted .8-1.6`, dieselben | Fehlalarm bei 3 Körpern | Fehlalarm bei denselben 3 | keiner |
| Künstliches Gleiten ab 2 % der Körpergröße im geprüften Zeitraum | im Fehlalarm nicht zu erkennen | gemeldet | gemeldet |

Die Kollisionsprüfung zwischen Endgliedern findet einen Fehler, den die Sichtprüfung zu 0.60 übersehen hat: Beim sechsbeinigen Käfer (unseen 7) stecken benachbarte Beine in 7 bis 12 Bildern ineinander. 0.61 meldete READY, jetzt steht dort FIX.

Zehn ältere Aufträge ergeben bitgleiche Dateien. 200 Hindernis-Szenen: 182 ohne Befund, keine anders als mit 0.61.

## Warum der Rochen rückwärts flog

`body=X,Y,Z` dreht sich mit `face`, `at=X,Z` nicht. Die Anleitung sagte das nicht. In allen drei Läufen schrieb der Agent die Bahn als `body` in Szenenkoordinaten, und das Tool drehte sie mit. B4 und C4 gelten deshalb als nicht gelungen. Die Anleitung schwebender Körper nennt jetzt `at` mit `face` für die Bahn und `body=0,Y,0` für die Höhe. `check` meldet `MOTION body travels sideways or backwards`, wenn eine so geschriebene Bahn nicht zur Blickrichtung passt. Absichtliches Rückwärtsfliegen mit `at` bleibt ohne Meldung.

## Offen

- Streichen über gekrümmte Flächen kostete drei der zehn Korrekturen und bleibt bei Lücken bis 9 mm.
- Unerreichbare oder überlappende Zielposen kosteten zwei weitere.
- 0.62 ist nicht neu mit Agenten gemessen.
