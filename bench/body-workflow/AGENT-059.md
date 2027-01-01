# Kürzer zum fertigen Clip mit 0.59.0

Verglichen mit dem frischen Stand 3839144. Für ein unbekanntes Skelett genügen im erfolgreichen Durchlauf die folgenden Befehle. Zwischen dem ersten und zweiten Aufruf schreibt der Agent die Posen neben die Modelldatei.

```sh
node bin/animscribe.js guide body out/workflow/tripod.glb
node bin/animscribe.js check out/workflow/fruit.rig
node bin/animscribe.js export out/workflow/fruit.rig --keep --verify -o out/workflow/fruit.glb
```

Der Guide zeigt die erkannten Ketten und einen Startclip. Der Gehweg zur Oberseite des ersten geeigneten Objekts ist eine geometrische Schätzung. Namen, Ziel und Bewegung müssen zur Aufgabe passen. Ohne Datei gibt es eine kurze Vorlage. Die bisherige Referenz bleibt mit `guide body --full` verfügbar.

`check` nennt pro Clip READY, FIX oder REVIEW. Stilhinweise bleiben sichtbar. Unerledigte Erwartungen, Balancehinweise und Timingwarnungen werden nicht als bloßer Geschmack eingestuft. READY bedeutet, dass die technischen Prüfungen bestanden sind. Die gewünschte Wirkung muss der Agent selbst beurteilen.

## CLI-Messung

Für beide Fassungen dieselben Heavy- und Play-Posen aus fruit.rig, mit vier Erwartungen. Gezählt sind die Unicode-Zeichen der Standard- und Fehlerausgabe einschließlich Zeilenenden. Der Aufruf ohne Thema ist nicht Teil dieses Vergleichs.

| Schritt | 3839144 | Neu |
|---|---:|---:|
| guide body und pose bzw. guide body mit Datei | 9077 + 872 | 1615 |
| check | 521 | 651 |
| export --keep --verify | 492 | 492 |
| Summe | 10.962 | 2.758 |
| CLI-Aufrufe | 4 | 3 |
| Befunde vor und nach Export | 0 / 0 | 0 / 0 |

74,8 % weniger Ausgabe. Der Vergleich misst CLI-Aufrufe mit identischen Eingaben. Die ursprünglich berichteten 26 Agentenschritte und acht Feinschliffaktionen wurden nicht nachgespielt. Tokenverbrauch und eingesparte Agentenrunden bleiben offen.

## Abstand beim Gehen

Die Planung hält bei benachbarten Ketten eine kleine Reserve ein, statt die Prüftoleranz als erlaubtes Einsinken auszunutzen. Bei Überlappungen in der Ruhehaltung zählt die zusätzliche Tiefe. Die Schwellen des Prüfers sind unverändert.

Der genaue 90-Bilder-Clip mit 4,9 cm Tiefe war im Klon nicht identifizierbar. Der separate Test nutzt den tiefen Gang aus body-yield.test.js über 301 Bilder. Gemessen wird die größte Kapselüberschneidung zwischen allen Knochen von Vorderbein und Rüssel je Frame ohne Ruheabzug. Negative Werte bedeuten Abstand. Die drei zusätzlichen radialen Körper wurden erst nach der Implementierung erzeugt.

| Beine | Bilder über 1 cm vorher → nachher | Maximum in cm vorher → nachher | GLB vorher → nachher in cm |
|---|---:|---:|---:|
| 3 | 25 → 0 | 1,905 → −0,546 | 1,893 → −0,556 |
| 5 | 20 → 0 | 2,422 → −0,543 | 2,385 → −0,551 |
| 7 | 49 → 0 | 3,276 → −0,688 | 3,282 → −0,668 |
| 9 | 15 → 0 | 1,982 → −0,381 | 1,991 → −0,381 |

Alle vier Gänge sowie Spinne, Hopper und Tausendfüßer hatten intern und nach GLB-Export jeweils null gemeldete Probleme in beiden Versionen. Die Zusatzmessung prüft die Geometrie unabhängig von der Meldeschwelle, mit demselben Kapselmodell. Ein lückenloser Abstand für beliebige Netzgeometrien oder fest überlappende Ansätze ist nicht garantiert. Die Ausgaben von check für pick_up.rig, cat.rig, dog.rig und horse.rig stimmen vor und nach der Änderung überein.

Die zusätzliche Reserve gilt nur für Fortbewegung. Ein erster Versuch veränderte auch stationäre Posen von Spinne und Raupe. Nach der Eingrenzung bestanden alle 499 Tests einschließlich der drei neuen Regressionstests.

## Reproduktion

Im neuen Repo ausführen. Für den Vergleich die alte Fassung in ein frisches Nachbarverzeichnis entpacken.

```sh
git archive --format=tar -o agent-base.tar 3839144
mkdir ../agent-base-059
tar -xf agent-base.tar -C ../agent-base-059
node bench/body-workflow/agent-059.mjs ../agent-base-059
node bench/body-workflow/agent-059.mjs
node --test --test-reporter=spec
```

Die beiden CLI-Protokolle liegen unter out/workflow/before-059.json und out/workflow/after-059.json.
