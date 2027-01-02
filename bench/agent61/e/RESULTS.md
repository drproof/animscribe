# Wiederholung der zwölf Aufgaben auf 59257b7

Sechs von zwölf ohne Neuschreiben, erforderlich waren zehn. Die beiden gezielt bearbeiteten Fälle E10 und E11 gelangen im ersten Versuch. Kein allgemeiner Effizienzgewinn.

|Messung|0.61, A+B wie ursprünglich bewertet|E|
|---|---:|---:|
|Ohne Korrektur gelungen|6/12|6/12|
|CLI-Aufrufe + Schreibvorgänge|60 + 21|68 + 22|
|Überarbeitungen|9|10|
|Sekunden summiert|381|400|
|Tokens gesamt|976649|1053366|
|Tokens ohne Cache|36687|38325|

Identische GLBs aus a/1–8 und c/1–4, Aufgaben aus ../a/tasks.json und ../c/tasks.json in dieser Reihenfolge. Zwölf neue Agenten ohne Verlauf, je ein Lauf nach dem Protokoll in ../README.md. Alle sahen nur Auftrag, Modell und CLI, maximal drei Überarbeitungen. Zähler wie in ../RESULTS.md bis zum letzten Arbeitsaufruf. Die Testsuite lief teilweise parallel. Keine Schätzung von Kosten. Die Messung bezieht sich auf bekannte Aufgaben und enthält Stichprobenstreuung. Die Zwischenfassung A+C war kein gemeinsamer Versionsstand.

## Einzelprüfung der Exporte

Sieben Bilder aus je zwei Richtungen, zusätzlich Frame-Messung mit bench/agent61/audit.mjs und Prüfung der Eingaben. Alle zwölf Enddateien haben null harte Befunde. Zehnmal READY, zweimal REVIEW. Elf Aufträge visuell plausibel, E3 bleibt beim durchgehenden Kontakt grenzwertig. Bei E10 wird die Maschine als fest montiert bewertet. Sichtkontrolle und Stichproben garantieren keine kollisionsfreien Zwischenbilder.

|E|CLI + Schreiben|Sekunden|Tokens ohne Cache|Bildurteil und Anlass zum Neuschreiben|
|---|---:|---:|---:|---|
|1|3 + 1|34|1559|Rüssel tippt an, ca. 1 mm Spalt, 65 mm Würfelabstand. Nebenarme steif.|
|2|4 + 2|38|1871|Erst 4 mm im Würfel, nach Korrektur ca. 0,3 mm. Kufen stehen, Kugel 27,5 mm frei.|
|3|6 + 4|60|3634|Dreimal Eindringen korrigiert. Kleine vor großer Kugel. REVIEW wegen Spalten bis 7 und 9 mm beim Streichen. Keine sichere dauerhafte Berührung.|
|4|3 + 1|21|1418|Flügel vor Schwanz, klarer zeitlicher Abstand, ruhige Endpose.|
|5|7 + 2|38|3296|Zu hohe, überlappende Ziele erkannt. Nach Korrektur schließt die Blüte symmetrisch und öffnet langsam.|
|6|5 + 3|26|2596|Unerwünschte Schritte entfernt, danach Rückkehr des Beins statt ruhenden Rumpfs geprüft. 24 cm Hub, vier Beine stehen.|
|7|10 + 1|34|6164|Zweimal abwechselndes Nicken, etwas mechanisch. Fehlerhafter look-Aufruf, kein Neuschreiben.|
|8|4 + 2|26|2919|Unerreichbare Ziele, Sprünge und Kollisionen. Mit Winkeln wandert die Welle in 0,18-s-Schritten von 25 bis 66 cm langen Stacheln.|
|9|3 + 1|16|1622|Fühler trifft, bis 1,8 mm Überlappung, Balken 13,5 cm frei.|
|10|3 + 1|18|1967|Mitte bei 0,43 s, außen bei 1,43 s, Rückkehr. Spitzen 80 cm getrennt. REVIEW wegen Balance der Mechanik.|
|11|6 + 1|32|3120|Fünfter Fuß vom Agenten als Bein deklariert. Zweimal weit geöffnet. Alle fünf Fußspitzen maximal 0,71 mm vom Start entfernt.|
|12|14 + 3|57|8159|Trotz READY mitrotierende Bahn und gespiegeltes Nachschwingen zweimal korrigiert. Endfassung taucht in 130°-Linkskurve mit abklingendem Ausschlag. Fehlerhafter look-Aufruf.|

**Fehlendes Ziel bei READY.** Im ersten Export E12 verlief die Bahn nach der Drehung gegen die Blickrichtung. Von 2,4 bis 4 s ging X von −78 auf −151 cm, der Kopf lag dabei weiter in positiver X-Richtung als der Körper. Die drei Ziele prüfen nur Sinken und Auslenkung. Bei der Nachmessung der alten Rochen B4 und C4 fiel derselbe Rückwärtsdrift auf. Das korrigiert das bisherige Bildurteil für B4 und C4. Mit diesem strengeren Kriterium waren es ursprünglich 5 statt 6 von 12 ohne Neuschreiben. Kein vergleichbarer eindeutiger Fehler in den finalen READY dieser Runde.

## Technik

0112da6 verfolgt die Kontaktpunkte der Sohle über die Zeit, statt nach Float32-Rundung zwischen gleich tiefen Ecken zu springen. Die Grenze bleibt unverändert. Ein Kontrolltest verschiebt die Füße tatsächlich um 9,8 cm und muss scheitern. Auch alleinstehende planted-Ziele überleben den Export und werden im Rückimport geprüft.

59257b7 reserviert für gleichzeitige .top-Ziele derselben Pose getrennte Stellen auf der Oberseite. Bewertet werden Reichweite, Lage der ruhenden Spitze, Oberflächenhöhe und Abstand. Beide Schreibweisen für das Paar sind getestet. Der alte B2-Entwurf erreicht nun 80 cm statt 0,085 mm Mindestabstand. Offene Grenzen sind gekrümmte Flächen, zeitlich versetzte Reservierungen und zu kleine Auflagen. Es gibt keine Garantie für eine vollständige Belegung. Die Balancewarnung bleibt erhalten.

Nächster sinnvoller Schritt ist eine Prüfung von Flugrichtung gegen Blickrichtung mit expliziter Möglichkeit für Rückwärtsflug sowie ein Oberflächenpfad für streichenden Kontakt. Für look sollten dieselben Spitzennamen wie bei check funktionieren.

536 Tests bestanden, keine ausgelassen. pick_up.rig ohne Befund. Zum Nachstellen siehe ../RESULTS.md, die Endentwürfe hier als f.rig neben das jeweilige Modell legen. Unter out/e/1 bis out/e/12 liegen Modell, Entwurf, out.glb, nummerierte Logs, s.png und audit.json. Die Zwischenentwürfe sind nicht vollständig archiviert.
