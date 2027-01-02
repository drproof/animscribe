# AnimScribe 0.61 im Blindtest

Der Guide wurde kürzer. Die vier unabhängigen Vergleichsaufgaben gelangen damit seltener auf Anhieb. Für die Schlussfassung gibt es technische Nachtests, keinen weiteren Blindlauf.

## Messung

Kontrolle A und B mit astra-freeze-061 (9c9604c), C mit dae7d98 plus unveränderten Testdaten in 5abb903. Zwei separate Aufgabenautoren, je Ausführung ein neuer Agent ohne Gesprächsverlauf. Keine Codeänderung während der Läufe. In B und C paarweise identische Modelle und Aufträge. Je ein Lauf, kein belastbarer allgemeiner Effekt. Erfolgreich bedeutet visuell plausibel und Auftrag erfüllt. Eine Korrektur ist jedes Neuschreiben nach dem ersten Entwurf. Die erste Fassung wird nur bei unverändertem Entwurf und gutem Endergebnis als Erfolg gezählt.

|Gruppe|Erstversuch|Endergebnis|CLI + Schreiben|Korrekturen|Sekunden|Gesamttokens|davon Cache|ohne Cache|Zeichen erster Guide|
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
|A acht 0.61|4/8|5/8|36 + 15|7|270|569264|549549|19715|14577|
|B vier 0.61|2/4|3/4|24 + 6|2|111|407385|390413|16972|8702|
|C vier kürzer|1/4|4/4|30 + 9|5|135|471818|456154|15664|5122|

Summen der Agenten, keine parallele Wandzeit. usage.json enthält Zähler der lokalen Sitzungen bis zum letzten Arbeitsaufruf vor der Schlussantwort, Sekunden gerundet. Gesamt zählt wiederholten Kontext mit, Differenz zum Cache ist kein Abrechnungspreis. Guide nach LF-Normalisierung, nur 01.txt. Die finale Fassung 54e4b98 ergibt 8673 Zeichen auf A und 5039 auf den vier Vergleichsmodellen. Die Verkürzung im Agentenvergleich betrug 41 %, der Rückgang ohne Cache 7,7 %. Mit Cache stieg der Verbrauch.

## Bild- und Kontaktprüfung

Je Export sieben Zeitpunkte aus zwei Richtungen, zusätzlich Frame-Messungen an Ketten und modellierten Oberflächen. Kleine Durchdringungen und Knicke zwischen Stichproben sind visuell nicht sicher auszuschließen. Kapselüberlappung ist keine exakte Mesh-Tiefe.

|Fall|CLI + Schreiben|s|ohne Cache|Urteil am Export|
|---|---:|---:|---:|---|
|A1 Rüssel|3 + 1|26|1859|READY, Kugel bis 0,8 mm erreicht, Würfel 65 mm frei. Etwas abrupter Wechsel, starre Ohren.|
|A2 Zange|7 + 4|71|4037|FIX trotz beider erfüllter Ziele. Kufen sinken 2,3 cm und gleiten bis 22,4 cm. Fast 5 cm im Würfel, Kugel frei.|
|A3 Fühler|3 + 1|35|1989|READY, kleine vor großer Kugel, beide bis 0,6 mm erreicht. Etwas abrupte Beschleunigung.|
|A4 Flügel|4 + 2|30|1931|Erst unbekannte .tip-Namen, dann READY. Flügel 78 cm abwärts vor Schwanz 80 cm aufwärts.|
|A5 Blüte|3 + 1|27|1965|Falsches READY. Schließt und öffnet langsam, aber Blattenden durchdringen sich. Zentren ca. 24 mm auseinander bei rund 100 mm summierten Radien.|
|A6 Hinterbein|6 + 4|33|2517|FIX, 21,1 cm Hub, 10,9 cm Rutschen. Agent senkte selbst gewählte Mindesthöhe von 25 auf 10 cm.|
|A7 Doppelkopf|7 + 1|31|3531|READY, einander zugewandt und versetzt nickend, etwas steif.|
|A8 Stachelreihe|3 + 1|17|1886|READY, Welle über sieben Stacheln in richtiger Reihenfolge.|
|B1 / C1 Schnecke|4 + 1 / 5 + 2|17 / 24|2701 / 2565|Beide READY. Fühler trifft, Balken 13,5 cm frei. Kleine Überschneidung 1,2 / 0,7 mm. C korrigierte erst 9,4 mm Lücke.|
|B2 / C2 Hämmer|4 + 2 / 9 + 4|20 / 34|2502 / 4200|Beide REVIEW wegen Balance 17,6 cm außerhalb der Auflage. Mitte vor Außenpaar und Rückkehr stimmen. B zielt zweimal auf dieselbe Plattenmitte, Spitzen nur 0,085 mm auseinander. C nach drei Winkelkorrekturen sauber getrennt, 80 cm Abstand.|
|B3 / C3 Krone|8 + 2 / 11 + 2|37 / 47|5039 / 5944|In beiden Erstentwürfen meldete check beim internen GLB-Test 9,8 cm Fußbewegung trotz erfüllter Quellziele. Mit mech READY, fünf Füße fest, zweimal aufgefächert. Etwas mechanisch.|
|B4 / C4 Rochen|8 + 1 / 5 + 1|37 / 30|6730 / 2955|Beide READY. Enge Linkskurve 127° / 108°, deutlicher Sinkflug und gedämpfte Schwanzbewegung. Kleine Spitzen im Bild schwer trennbar, Bewegungswerte zusätzlich kontrolliert.|

Damit ein eindeutiges falsches READY unter sechs finalen READY in A, keines unter je drei in B und C. B2 blieb trotz übersehener Kollision REVIEW. C2 zählt als visuell erfüllt mit offener Balancefrage. Keine weiteren eindeutigen Knicke oder Kontaktverluste in den geprüften Endbildern. READY beweist keine vollständige Auftragserfüllung, etwa wenn nur Auslenkung statt Reihenfolge geprüft wird.

## Änderungen und Grenzen

* Der Guide zeigt weniger allgemeine Optionen und prüft bei problematischem Anmarsch auch stationäre Kontakte an der nahen Objektseite. Er trennt Ketten und Spitzen und zeigt Freiraumziele. Keine Auswertung des Auftragssatzes.
* Höhenziele akzeptieren auch .tip. Getrennte Endglieder mit gemeinsamem Ansatz werden auf Kollision geprüft. Für gedrängte Spitzen und Beinheben werden geometrische Alternativen mit den bestehenden Prüfungen und GLB-Rückprüfung getestet. AUTO nennt die ursprünglichen Fehler.
* Technische Nachtests D ohne neue Agenten. D2 neuer Guide für Wuerfel plus Freiraumziel, ca. 0,1 mm Überschneidung und 27,4 mm Abstand zur Kugel. D5 und D6 unveränderte Endentwürfe aus A. 15 % Öffnung Richtung Ruhepose und vertikaler Hub beseitigen die Befunde. 
* Nach C wurden Hinweise zu Spiegelwinkeln, Boden und weiteren Objekten wiederhergestellt und bewegliche Unterketten statt Null-Längen-Gelenken berücksichtigt. Die Schnecke erreicht damit im Guide die Kugel bei 13,5 cm Balkenabstand. Kein nachträgliches Anrechnen als Agentenerfolg.
* Offen bleiben automatische Wahl getrennter Schlagpunkte, Balance bei befestigten Maschinen, Stabilität der Fußklassifikation beim Export und nicht deklarierte Absichten. Als Nächstes getrennte Kontaktpunkte vorschlagen und das Ergebnis beim Modell-Guide bereits nach GLB-Rückprüfung zeigen.

## Dateien und Wiederholung

Im Testordner out liegen a/1 bis a/8, b/1 bis b/4, c/1 bis c/4 und d/2, d/5, d/6. Jeweils model.glb, f.rig, out.glb, s.png, p.png und audit.json. Nummerierte Ausgaben dokumentieren die Aufrufe, keine vollständigen Zwischenentwürfe. Im Git-Verzeichnis bench/agent61 liegen Endentwürfe, Aufgaben, Modellgeneratoren und Zähler. B verwendet die Aufgaben aus c/tasks.json.

In einer separaten Arbeitskopie mit den Benchmarkdateien erzeugen node bench/agent61/models.mjs und node bench/agent61/extra.mjs die Modelle A und C. Für B das jeweilige Modell C übernehmen. Im Fallordner den passenden Entwurf als f.rig ablegen und die CLI der angegebenen Version verwenden.

```powershell
node ../../../bin/animscribe.js guide model.glb
node ../../../bin/animscribe.js check f.rig
node ../../../bin/animscribe.js export f.rig --keep --verify -o out.glb
node ../../../bin/animscribe.js sheet out.glb --views 3/4,side --cols 7 -o s.png
```

Vom Projektstamm aus beispielsweise node bench/agent61/audit.mjs b/2 c/2. Das Audit verwendet den neuen Prüfer. Für die damalige Einstufung gelten die nummerierten Originalausgaben.

Gesamtlauf mit node --test --test-reporter=spec auf 54e4b98. Alle 534 Tests bestanden, davon sieben neue, keine übersprungen. node bin/animscribe.js check examples/pick_up.rig meldet Walk, Stand, Pick und Tidy_up ohne Befund.
