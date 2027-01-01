# Sichtprüfung der drei Runden auf 0.60

Nachgerechnet aus den Protokollen: 96 und 89 Schritte, 37902 und 37525 ungecachte Tokens, 372 und 327 Sekunden für je 16 Agenten. Alle Zahlen stimmen mit den Berichten überein. Alle 530 Tests von fdefdeb bestehen auch unter Linux. Die 16 Endfassungen passen im Bild zum Auftrag, keine Spitze steckt in einem Gegenstand.

## Was bleibt

- Runde 1, [RESULTS.md](RESULTS.md): Die Spitze bleibt auch beim Anfahren und Abheben über der Oberseite. Der Kran (4) steckte mit 0.60 beim Abheben 4,6 mm im Block, jetzt nicht mehr. Dazu kommen die Meldungen `AXES`, `MOTION` und die feste Grenze von 3 mm auf ebenen Flächen.
- Runde 2, [SEMANTIK.md](SEMANTIK.md): `expect motion ...` misst den Auftrag und wandert mit in die Datei.
- Aus Runde 3: `check` öffnet bei Clips mit solchen Zielen die gespeicherte Fassung und meldet `GLB ...`, wenn erst sie einen Befund hat. Paare dürfen in `kind` ohne `.lr` stehen.

## Was nicht bleibt

Runde 3 leitete die Ziele mit einer Zeile `intent SATZ` aus dem Auftragstext ab und änderte Posen, bis sie dazu passten. 16 frische Agenten lösten damit 10 Aufgaben im ersten Entwurf, 14 am Ende. Die Wortliste war an genau diesen 16 Sätzen entwickelt.

Gegenprobe mit 38 anderen Sätzen, 28 davon zu denselben 16 Körpern und 10 zu den Aufträgen aus BLINDTEST-10B:

| Ergebnis | Sätze |
|---|---:|
| nicht verstanden, bleibt bei REVIEW | 29 |
| ganz oder zum Teil verstanden | 6 |
| ins Gegenteil verkehrt | 3 |

Bei „nähert sich der Kugel bis auf drei Zentimeter, ohne sie zu berühren“ schob das Tool die Spitze von 4,3 cm Abstand an die Kugel und meldete READY. Bei „ohne den Boden zu berühren“ setzte es den Fühler auf.

Den Satz versteht der Agent, der ihn liest. Der Guide nennt ihm deshalb die messbaren Formen mit den Namen seines Körpers, und er schreibt die Ziele selbst. `A clear B 2cm` steht für das, was nicht berührt werden darf.

## Gegenprobe ohne `intent`

Die 16 Endfassungen mit den Zielen aus goals.json: 14 bestehen im Entwurf und in der Datei. Trommler (14) und Polyp (16) melden FIX mit 17,4 und 3,5 mm Abstand. Diese beiden hatte vorher nur die automatische Änderung geschlossen.

Der Ablauf ist ohne `intent` nicht neu mit Agenten gemessen.
