# AnimScribe 0.59 · Wiederholung mit anatomischer Guide-Auswahl

Stand 59e82b2 gegenüber cf89110. 9 von 10 Aufgaben ohne Änderung nach dem ersten Entwurf, zuvor 6. Acht Aufgaben in höchstens fünf Schritten, zuvor vier. Alle elf Clips nach erneutem Öffnen ohne technische Befunde. Die Messung betrifft den Arbeitsablauf. Es gab keine visuelle Jury.

Zehn neue Agenten ohne geerbten Verlauf, je ein separater Ordner mit einer per SHA-256 abgeglichenen model.glb. Dieselben Aufträge wie zuvor. Erlaubt waren die AnimScribe-CLI ab guide und der eigene Ordner. Die Agenten kannten den Zielwert nicht. **Die Aufgaben waren bei der Entwicklung bekannt.** Die Vorlagen enthalten passende Bewegungsbeispiele, teilweise sehr nah am Auftrag. Ein Lauf pro Fall erlaubt keine Aussage zur Erfolgsquote bei neuen Körpern oder anderen Aufträgen.

| Aufträge in Ordnerreihenfolge | Schritte alt → neu | CLI neu | Änderungen neu | Tokens ohne Cache-Treffer | CLI-Tokens | s |
|---|---:|---:|---:|---:|---:|---:|
| Dreibein, Rüssel 0,3 s auf Frucht und hoch, schwer und verspielt | 5 → 4 | 3 | 0 | 2139 | 953 | 22 |
| Oktopus, Perle 0,3 s von oben antippen und über 32 cm | 16 → 4 | 3 | 0 | 1680 | 587 | 16 |
| Taster, 0,5 s Knopfkontakt und zurück | 5 → 4 | 3 | 0 | 1497 | 435 | 15 |
| Spinne, 50 cm vor und linkes Vorderbein zur Warnung heben | 5 → 4 | 3 | 0 | 1712 | 802 | 16 |
| Greif, Flügel drohend ausbreiten, Kopf senken und Flügel falten | 8 → 4 | 3 | 0 | 1746 | 580 | 17 |
| Schlange, aufrichten, halten, vorstoßen und zurück | 7 → 6 | 4 | 1 | 1692 | 412 | 19 |
| Flossentier, ducken, 40 cm springen und abfedern | 8 → 4 | 3 | 0 | 1911 | 595 | 18 |
| Laufroboter, 1 m gehen, Halt, links und rechts schauen | 7 → 4 | 3 | 0 | 1529 | 610 | 17 |
| Tausendfüßer, versetzte Beinwellen am Ort, 30 cm/s im Loop | 18 → 4 | 3 | 0 | 1760 | 750 | 16 |
| Raupe, Kopf heben, zweimal kauen und zurück | 5 → 6 | 5 | 0 | 2328 | 1078 | 42 |
| Gesamt | 84 → 44 | 33 | 1 | 17994 | 6802 | 198 |

Jeder CLI-Aufruf und jeder Schreibvorgang am Entwurf zählen separat. Standardfolge je Fall im Modellordner mit CLI unter node ../../../bin/animscribe.js

1. `guide`
2. f.rig schreiben
3. `check f.rig`
4. `export f.rig --keep --verify -o out.glb`

Die Schlange blieb bei 2,15 s um 9,2 cm zurück. Der Agent änderte zwei Z-Ziele von 95 auf 86 cm und prüfte erneut. Der vorgeschlagene Körperversatz wäre für eine ortsfeste Bewegung ungünstig. Die Raupe bekam einen zusätzlichen Hilfeaufruf ohne Argumente, dann `export f.rig -o out.glb` und `check out.glb`. Hier fehlt der direkte Exportabweichungsvergleich. Keine weitere Überarbeitung.

64 → 33 CLI-Aufrufe, 10 → 1 Überarbeitungen. Bis zum letzten Arbeitsaufruf laut Agentenzählern 522428 Tokens einschließlich 504434 Cache-Treffern. Ohne diese 14415 Eingabe- und 3579 Ausgabetokens gegenüber zusammen 38322 zuvor. Mit Abschlussberichten ohne Treffer 21399 gegenüber 42266. Keine Kostenrechnung. Separat gemessene CLI-Ausgaben mit o200k_base, LF-normalisiert, 24185 → 6802 Tokens. Zeiten je Agent gerundet ab Start bis zum letzten Arbeitsaufruf, teils parallel, Summe 298 → 198 Sekunden. Bei der Raupe überschnitt sich die Messung mit dem Start der Testsuite.

## Messungen an den Exporten

- Rüsselspitzen enden bei 75,8 und 70,8 cm. Stichproben an den Hautvertices des Endgelenks im Kontaktfenster ergeben 0,23 bis 1,33 mm Abstand. Beim Oktopus 1,37 bis 2,51 mm Abstand und 43,1 cm Endhöhe. Beim Taster 1,63 bis 1,71 mm Eindringtiefe trotz bestandener Prüfung. Vertex-Abstände sind keine vollständige Flächenprüfung.
- Spinne 50 cm Weg, Beinspitze bis 47,7 cm hoch. Flügelspitzen des Greifs von rund 49 auf 105 cm seitlich, Kopf um rund 21 cm gesenkt. Schlangenspitze bis 71,1 cm hoch.
- Flossentier 40 cm Weg mit Flugphase, Roboter 100 cm mit beidseitigem Kopfausschlag. Tausendfüßer ohne Verschiebung, zeitversetzte Kontakte und identische Gelenkpositionen am Schleifenübergang. Raupe mit zwei Kieferöffnungen relativ zum Elternknochen um rund 13 und 12 Grad.

Der Guide wählt nach Importfähigkeit, bei einer einzelnen GLB automatisch. Die Vorlagen nutzen Kettenrollen, Standbeine, Objektlage und Reichweite. Bei mehreren Objekten wird bisher das erste mit geeignetem Namen verwendet. Die Vorlage kennt die Nutzerabsicht nicht. Als Nächstes ortsfeste Reichweitengrenzen direkt bei REACH angeben und die Auswahl mit unbekannten Aufgaben sowie mehreren möglichen Zielen prüfen.
