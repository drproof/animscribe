# Zufallskörper

60 zufällige Körper (`random.mjs`, zwei bis acht Beine, 20 cm bis 5 m groß) und 21 gebaute (`hand.mjs`). Auf jedem laufen dieselben einfachen Entwürfe, wie ein Agent sie beim ersten Versuch schreiben würde. ✓ heißt: `check` findet nichts.

```sh
node bench/random/all.mjs acts6                  # alle Aufgaben aus acts6.mjs, 60 Körper, etwa 90 Sekunden
node bench/random/all.mjs acts5 stolper,graben   # nur diese Aufgaben
SET=hand node bench/random/all.mjs acts6         # die gebauten Körper (PowerShell: $env:SET='hand')
NB=6 node bench/random/all.mjs acts6             # kleiner Probelauf
node bench/random/acts6.mjs z12 heb0             # ein Körper, eine Aufgabe
```

Ein paar Entwürfe sind auf manchen Körpern unmöglich, zum Beispiel ein Menschenmund am Boden. 100 % sind deshalb nicht das Ziel. Kein Befund heißt auch nicht, dass es gut aussieht: immer Bilder ansehen.

Stand nach `a39c037`, 60 Zufallskörper, Zahl der Körper mit Befund:

| Aufgabe | Befunde | woran es liegt |
|---|---:|---|
| `hochseh` Kopf weit nach oben | 53 | REACH, er müsste sich aufrichten |
| `scharr` mit dem Fuß scharren | 45 | SLIDE, der Fuß geht ohne Heben zurück |
| `stolper` im Lauf stolpern | 33 | JUMP, SLIDE und kleine HIT der Beine |
| `fress`, `trink`, `schnapp` Maul am Boden | 16, 14, 12 | REACH, steifer oder kurzer Hals |
| `aufbaeum` aufbäumen | 15 | noch nicht untersucht |
| `seite`, `hoch` Hand weit zur Seite, nach oben | 12, 11 | REACH |
| `heb0`, `heb1`, `heb2` vom Boden aufheben | je 4 | HIT, der Arm streift das Knie |
