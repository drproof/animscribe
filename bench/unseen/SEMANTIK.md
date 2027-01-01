# Semantische Bewegungsprüfung für AnimScribe 0.60

Die 16 gespeicherten Blindversuche wurden erneut geprüft, ohne die Posen zu verändern. Dazu kommen die fünf separat korrigierten Kontrollen. Keine neuen Agentenläufe und keine neue Bewertung der künstlerischen Qualität. Die Ziele in goals.json sind nachträglich aus den Aufträgen abgeleitet. Sie waren bei der Implementierung bekannt. Die Prüfung misst diese Eigenschaften und versteht keinen freien Auftragstext.

## Ergebnis

Keiner der vier zuvor beanstandeten Originalexporte 4, 10, 11 und 12 erhält mit den hinterlegten Zielen READY. Auch der Polyp und der nachgestellte Zwischenstand des Trommlers werden erkannt. Für den Vergleich zählt die Spalte Alt-GLB. Der Kran wurde bereits im vorherigen Arbeitsschritt korrigiert. Die spätere Warnung allein hatte schon mehrere falsche Freigaben beseitigt.

|Nr.|Auftrag|RIG ohne Zusatz|RIG mit Zielen|neue GLB|Alt-GLB|
|---|---|---|---|---|---|
|1|Schlägel gleichzeitig und zurück|READY|READY|READY|READY|
|2|Ranke, Perle vor Würfel und zurück|READY|READY|READY|READY|
|3|Dreizack, drei Kontakte gleichzeitig und halten|READY|READY|READY|READY|
|4|Kran, beide Stufen in Reihenfolge|READY|READY|READY|FIX|
|5|Peitsche, feste Basis und maximale Streckung|READY|FIX|FIX|FIX|
|6|Signalarm, Grenzversuch mit Haltezeit|FIX|FIX|READY|READY|
|7|Käfer, vorwärts und am Ende still|READY|READY|READY|READY|
|8|Stelzentier, Kopf tief, Füße fest und zurück|READY|READY|READY|READY|
|9|Koralle, fünf Äste nacheinander|READY|READY|READY|READY|
|10|Gabelschweif, vorwärts und gegenläufig|REVIEW|FIX|FIX|FIX|
|11|Qualle, sinken und vier bewegte Fäden|FIX|FIX|FIX|FIX|
|12|Wächter, zwei Bodenkontakte und feste Füße|REVIEW|FIX|FIX|FIX|
|13|Luftqualle, einen Meter hoch und zurück|READY|READY|READY|READY|
|14|Trommler, zwei Kontakte|FIX|FIX|FIX|FIX|
|15|Schnabel, erst klein dann groß|READY|READY|READY|READY|
|16|Polyp, Kugelkontakt bei fester Basis|REVIEW|FIX|FIX|FIX|

RIG ohne Zusatz enthält weiterhin die ursprünglichen Erwartungen. Mit Zielen bestehen 8/16 Aufgaben sowohl im Entwurf als auch im alten und neuen Export. Bei den ursprünglichen Exporten allein sind es 9/16, bei den neuen Exporten allein 10/16. Im Entwurf sind es 9/16. Die Spalten sind nicht austauschbar. Der Signalarm erfüllt den Grenzversuch, aber der Entwurf verlangt zusätzlich einen numerisch unerreichbaren Ort. Die GLB enthält die Bewegung, nicht alle Solver-Zielvorgaben. Beim Ausliefern daher RIG und GLB gemeinsam prüfen.

## Befunde

- 4 dringt während des Abhebens in die obere Stufe ein. Die alte GLB ergibt HIT und eine bis auf 4,2 mm eingedrungene Spitzenprobe. Die neue Bewegung besteht.
- 5 bleibt mit der Spitzenmitte etwa 73 mm hinter dem idealisierten Kettenlimit. Dies ist ein zusätzlicher Verdachtsfall. Das Ideal berücksichtigt keine Gelenkgrenzen oder Hindernisse. Der Test beweist keine tatsächlich erreichbare bessere Pose.
- 6 meldet 11,6 cm REACH im Entwurf, der Export bleibt 14,4 mm hinter dem geometrischen Grenzwert. Das liegt innerhalb von 2 % der Kettenlänge.
- 10 hat eine seitliche Korrelation von +0,99 statt höchstens −0,75. 11 sinkt nur 3,4 mm, während alle vier Fäden relativ zum Körper ausschlagen. 12 hat rund 70 mm Luft. „Tastet“ wurde als echte Berührung ausgelegt.
- 14 hat im Endstand einen technischen HIT trotz zwei gemessener Kontakte. Ein zusätzlicher Nachbau des früheren Spalts mit Zielen bei ±5,3 cm ergibt 24,8 mm Luft. Die alten Einzelbedingungen akzeptieren diese Distanz, die neue Prüfung verwirft sie. 16 verfehlt das Kontaktlimit von 3 mm mit rund 3,6 mm.
- Die reparierten Kontrollen replay (4), r10, r11, r12 und r14 bestehen in allen vier Spalten. Keine Kontrolle zählt zur Erfolgsquote.

## Nachstellen

Aus dem Repo mit `node bench/unseen/semantic.mjs`. Modelle und Posen kommen aus dem Repo. Für den zusätzlichen Vergleich mit archivierten GLBs werden die alten Dateien unter `out/u/NUMMER/out.glb` verwendet, sofern vorhanden. Die Ausgabe unter `out/semantic` enthält pro Fall Modell, semantisch ergänzte RIG, neuen Export, Protokolle und eine gemeinsame results.json. Der Export enthält für Clips mit motion-Regeln sämtliche deklarierten Erwartungen. Alte GLBs wurden mit denselben Regeln im Speicher geprüft. Keine alte GLB wurde überschrieben.

Beispiel für einen gezielten Nachtest

```sh
node bin/animscribe.js check out/semantic/10/semantic.rig
node bin/animscribe.js check out/semantic/10/semantic.glb
node bin/animscribe.js check out/semantic/r10/semantic.glb
node bin/animscribe.js check out/u/12/out.glb -e "motion taps tentacle.tip floor 2"
```

Die Messungen sind diskrete Stichproben. Reihenfolge bedeutet getrennte Kontakte, Gleichzeitigkeit mindestens ein gemeinsames Bild. Ein geordneter Welleneinsatz beweist keinen harmonischen Rhythmus. Der Vorwärtsweg und die Endruhe prüfen weder die genaue Gangart noch den Bremsverlauf. Die Körperhöhe und die Ausschläge allein belegen keine plausible Wasserphysik. Die Schwellen für „tief“, „flott“ und „nah“ sind Testannahmen. Alle Werte stehen in goals.json.


Validiert mit node --test --test-reporter=spec auf b468f3e. 522 Tests bestanden, davon fünf neue Tests. pick_up.rig meldet Walk, Stand, Pick und Tidy_up jeweils OK.
