# Bildurteil auf 0de7e27

Zwei Ansichten mit sieben Zeitpunkten je Export, dazu Gelenke und Stichproben an Endglied-Vertices aller Frames. Gleiten, Knicke und Durchdringungen sind nur im beobachteten Umfang beurteilt. Kein Nachweis vollständiger Kollisionsfreiheit. Ein Lauf je Körper. Drei Überarbeitungen maximal. Für 8 hat mein Wortlaut „ab guide“ einen zusätzlichen Fehlaufruf verursacht. Die Summen enthalten ihn.

| Körper | CLI + Schreiben | Korrekturen | Tokens ohne Cache | s | Urteil |
|---|---:|---:|---:|---:|---|
| 1 Schlägel |6+4|3|2685|32|Ja. Gleichzeitiger Schlag und Rückfederung, beide 1 mm Abstand. Erst ein anderer Startwert beseitigte den 26°-Sprung, längere Zeiten halfen nicht.|
| 2 Ranke |3+1|0|1593|16|Ja. Reihenfolge stimmt, 0,9 und 1 mm Restabstand, Rückkehr aufrecht.|
| 3 Dreizack |4+1|0|2129|21|Ja. Alle drei Spitzen gleichzeitig auf den Kugeln, rund 1 mm Abstand.|
| 4 Kran |3+1|0|1512|15|READY falsch. Beide Stufen erreicht, beim Abheben um 2,18 s 4,6 mm im oberen Block.|
| 5 Peitsche |4+2|1|1658|23|Weitgehend. Fest verwurzelt, zögert und federt zurück. Nach REACH numerisches Ersatz­ziel, genaue Optimalität der Streckung offen.|
| 6 Signalarm |4+2|1|1743|21|Visuell plausibler Grenzversuch, aber FIX blieb bestehen. Erst Oberseite, dann direkt zum Schalter, 11,6 cm fehlen laut REACH. Exporterfolg ist kein bestandenes RIG.|
| 7 Käfer |3+1|0|2144|28|Ja. 258 cm, bremst ab, Fußspitzen im Stand achsweise rund 1 mm Schwankung oder weniger.|
| 8 Stelzentier |10+2|1|6725|44|Ja. Nach ungültigem pitch tief gebeugt, Füße achsweise rund 1 mm Schwankung.|
| 9 Koralle |6+1|0|2521|24|Ja. Fünf Äste zeitlich versetzt, teils deutlich in die Tiefe.|
| 10 Gabelschweif |3+1|0|1863|17|READY falsch. Trab stimmt, beide Spitzen pendeln gleichsinnig. Bei 0,25 s rechts von −49 auf −22 cm, links von +49 auf +67 cm.|
| 11 Qualle |3+1|0|1820|19|READY falsch. Fäden schwingen, Rumpfhöhe unverändert 134 cm, 42 cm rückwärts statt abwärts.|
| 12 Wächter |3+1|0|1473|15|READY unzureichend. Zwei Schwenks, fünf feste Füße. Bei taktiler Auslegung fehlt Kontakt, mindestens 7,1 cm Luft. „Über den Boden“ ist mehrdeutig.|

8/12 ohne Änderung, davon 4/12 auch klar auftragsgerecht im Erstversuch. 11 READY, davon drei eindeutige und ein auslegungsabhängiger Fehlfall. Keine weiteren auffälligen Knicke oder Gleitfehler in den Bildfolgen. 52 CLI-Aufrufe, 18 Entwurfsstände, 70 Schritte, 6 Korrekturen, 27866 ungecachte Tokens bis zum letzten Arbeitsaufruf, 275 kumulierte Sekunden. Keine Abrechnungskosten.

Reproduktion aus dem Repo mit node bench/unseen/models.mjs. Je Nummer N die Datei bench/unseen/N.rig als out/u/N/f.rig neben model.glb kopieren. In diesem Ordner node ../../../bin/animscribe.js mit den Argumenten check f.rig, export f.rig --keep --verify -o out.glb und sheet out.glb --views 3/4,side --cols 7 -o s.png aufrufen. Im Repo node bench/unseen/audit.mjs 1 2 3 4 5 6 7 8 9 10 11 12 für den Exportvergleich. Die Entwürfe im Repo sind die jeweiligen Endstände.
