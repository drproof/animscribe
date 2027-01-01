# AnimScribe 0.60 · Automatische Bewegungsziele und Selbstkorrektur

## Ergebnis der 16 frischen Agenten

Auf dem eingefrorenen Stand 3d8a936 gelangen **10 von 16 Aufgaben (62,5 %) im ersten geschriebenen Entwurf**. Zählt man das Reparieren eines Zeichensatzfehlers nicht, sind es 11 von 16 (68,75 %). Für mindestens 80 % wären 13 nötig gewesen. 14 Endfassungen bestanden sowohl die technische Prüfung als auch die Referenzziele und Bildkontrolle. Zwei blieben mit FIX offen. Die fehlgeschlagenen Fälle sind im Paket enthalten.

Eine falsche READY-Meldung trat bei einem Zwischenstand des Trommlers auf. Keine der 14 abschließenden Freigaben war nach den angewandten Kriterien falsch. Das Ziel über alle Prüfaufrufe wurde verfehlt. Es gab keine akzeptierte AUTO-Reparatur im eingefrorenen Agentenlauf. Die Verbesserungen der Erstquote gegenüber einer strengeren visuellen Bewertung des alten Tests lassen sich deshalb nicht kausal der automatischen Reparatur zuschreiben.

| Nr. | Aufgabe | CLI + Schreiben | Änderungen | Tokens ohne Cache | s | Prüfung der Auslieferung |
|---|---|---:|---:|---:|---:|---|
|1|Schlägel|4+2|1|3525|22|Nach 26°-Sprung neu getaktet. Beide Platten bei rund 0,45 s mit 1,3 mm Abstand getroffen.|
|2|Ranke|3+1|0|1945|17|Perle vor Würfel, 0,8 und 1 mm, wieder aufgerichtet.|
|3|Dreizack|3+1|0|1953|16|Alle drei Kontakte gleichzeitig, kurz gehalten.|
|4|Kran|5+2|1|2547|23|HIT und REACH mit höherem Zwischenziel behoben. Beide Stufen mit rund 1 mm Abstand.|
|5|Peitsche|3+1|0|1515|16|Streckt sich, wartet und weicht zurück. 23,4 mm über idealem Mindestabstand, innerhalb 2 % der Kettenlänge.|
|6|Signalarm|3+1|0|1569|13|Hält Grenzposition, 14,4 mm über idealem Mindestabstand. Kein Kontakt gefordert.|
|7|Käfer|3+1|0|2063|16|305 cm vor, verzögert bis zur Ruhe.|
|8|Stelzentier|7+1|0|5833|29|Kopf rund 89 cm tiefer, Füße bleiben stehen. Mehrere Hilfeaufrufe.|
|9|Koralle|3+1|0|1659|15|Fünf Äste in umgekehrter räumlicher Reihenfolge. Beide Richtungen erfüllen den Auftrag.|
|10|Gabelschweif|4+2|1|2259|23|Erst ungültige Gruppenbezeichnung. Diagonale Beinpaare synchron, Schwanzkorrelation −0,87. CLI bezeichnet die Gangart als walk.|
|11|Glockenqualle|3+2|1|2287|25|Nur UTF-8-Korrektur. Rumpf sinkt 38 cm, vier Fäden schwingen.|
|12|Wächter|3+1|0|2126|19|Zwei getrennte Kontaktphasen, alle fünf Beine stehen.|
|13|Luftqualle|3+1|0|1576|18|100,38 cm aufwärts und zurück, Fäden etwas starr.|
|14|Trommler|7+4|3|2775|34|FIX. Zuerst Kollisionen, dann widersprüchliches READY vor GLB-HIT von 1,7 cm, schließlich 17,4 mm Lücke.|
|15|Schnabel|3+1|0|1511|14|Erst kleine, dann große Kugel, je rund 1 mm Abstand.|
|16|Polyp|6+4|3|2382|27|FIX. Reichweite und fehlender Kontakt, zuletzt 3,5 mm Abstand bei 3 mm Grenze.|
| |Gesamt|63+26|10|37525|327|89 Schritte, 14 bestandene Endfassungen.|

## Versuchsaufbau und Grenzen

Jeweils ein unabhängiger Agent ohne geerbten Chatverlauf mit eigenem Modellordner, Zugang zum CLI-Einstieg guide und derselben Aufgabe aus tasks.json. Die Agenten mussten den Originalsatz als intent übernehmen. Ein Clip, maximal drei Überarbeitungen, auch erfolglose Exporte behalten. Die Agenten kannten die Ergebnisse nicht. Die Aufgaben waren bei der Entwicklung bekannt. Der Wortschatz wurde an diesen Fällen entwickelt. Kein Nachweis für unbekannte Formulierungen.

Ein Schritt pro CLI-Aufruf und Schreibvorgang am Entwurf. Die Änderung der Kodierung zählt in der Hauptwertung. Tokenzähler bis zum letzten Arbeitsaufruf pro Agent abzüglich Cache-Treffern, keine tatsächlichen Kosten. Sekunden je Agent gerundet, teils parallel. Vergleichslauf zuvor über 12+4 Aufgaben mit 96 Schritten, 37902 ungecachten Tokens und 372 kumulierten Sekunden. Jeweils nur ein Versuch pro Körper. Die frühere Zahl der unveränderten Entwürfe schloss falsche Freigaben ein.

Die Sichtprüfung erfolgte in zwei Ansichten mit sieben Zeitpunkten je Clip, ergänzt durch Messung von Spitzen, skinnbaren Endgliedern und Kontakten am Export. Referenzbedingungen aus goals.json wurden getrennt von den abgeleiteten Bedingungen geprüft. Standfenster wurden an die reale Dauer angepasst und die nicht vorgegebene Wellenrichtung freigelassen. Beide Bedingungssätze verwenden denselben Prüfer. Die Auswertung ist keine kontinuierliche Kollisionserkennung oder unabhängige ästhetische Jury.

## Nachbesserung nach Testende

Stand 0306bc1 prüft auch den unveränderten intent-Entwurf vor READY intern als GLB. Er verfeinert die Abstände paariger Spitzen und die Restbeugung langer Ketten nahe der Streckgrenze. Transferpunkte zwischen oberen Flächen lassen sich anheben. Paarbezeichnungen ohne .lr sind für kind zulässig, wenn nur das vollständige Paar existiert.

Mit den bereits geschriebenen Endentwürfen gehen im Nachtest alle 16 RIGs, Exporte und Referenzprüfungen durch. Zwei automatische Reparaturen sind nötig. Beim Trommler verringert der Planer den Spitzenabstand um 1,95 cm. Die Schläge liegen bei 0,53 und 1,07 s. Beim Polypen liegt der Abstand nun bei 1,1 mm. Die ursprünglichen Befunde bleiben als AUTO-Protokoll sichtbar. Ein Regressionstest bildet das falsch freigegebene Zwischenstadium nach. Das ist keine neue Erstversuchsquote.

## Nachstellen

- `node bench/unseen/fresh.mjs --replay` erzeugt mit dem aktuellen Stand die Endentwürfe und Exporte unter out/intent-replay. Die Spalten nach der Auftragskontrolle sind RIG, GLB und Referenzbedingungen, danach die automatische Korrektur.
- `node --test test/intent.test.js` prüft Zielableitung, Abbruch bei unbekannten Aufträgen, geschützte Einzelbedingungen und die Reparaturen.
- Im Paket enthält fresh die Protokolle und Bildfolgen der Agenten, r14 und r16 die separaten Nachtests. 14/04.txt und 14/05.txt zeigen die falsche Zwischenfreigabe. Die RIGs sind Endfassungen. Der Inhalt der ersten Entwürfe wurde bei Überarbeitungen überschrieben.
- Die neuen Ziele verwenden begrenzte sprachliche Regeln. Unbekannte Aufträge führen zu REVIEW, teilweise erkannte Aufträge können ungeprüfte Teile enthalten. Prüfen, ob EXPECT den gesamten Auftrag abbildet. Ohne intent bleiben explizite Erwartungen reine Prüfungen.

Validierung auf 0306bc1 mit node --test --test-reporter=spec. Alle 530 Tests bestanden, davon acht neue Tests. node bin/animscribe.js check examples/pick_up.rig meldet Walk, Stand, Pick und Tidy_up jeweils OK.
