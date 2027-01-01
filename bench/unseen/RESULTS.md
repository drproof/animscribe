# AnimScribe 0.60 · Unbekannte Aufträge

[Zwölf ursprüngliche Bildurteile und Einzelmessungen](BASELINE.md) · [Agentenzähler](usage.json) · [Testaufbau](README.md)

## Was bedeutet fertig?

8 von 12 Agenten haben ihren Entwurf unverändert gelassen. Nur 4 davon waren nach der unabhängigen Prüfung eindeutig erfolgreich. 11 Endentwürfe erhielten READY. Drei Freigaben waren falsch, eine vierte bei taktiler Auslegung ebenfalls. Als technische Kontaktannäherung wurde im Bildurteil ein Abstand von rund einem Millimeter akzeptiert. Für feinere Aussagen sind die Abstände der tatsächlich verformten Geometrie im Export wichtiger als die Posenwerte. Fehlende Absicht lässt sich aus einem Bewegungsclip allein nicht zuverlässig ableiten.

## Änderungen und Rückprüfung

- Der Solver prüft die gewichtete Pose auf dem Weg zu und von oberen Flächen. Dieselbe Kran-RIG hob nach der Änderung ohne Eindringen ab. Am oberen Block wechselte das Minimum von −4,6 auf +0,9 mm. Die ursprüngliche GLB liefert nun HIT.
- Feste Körper bekommen beim Reichweitenfehler ein numerisches Ziel für den Versuch. Unmögliche Pflichtkontakte bleiben Fehler. Der Schalterarm wird als möglicher Effektor angeboten. Das bisherige RIG 6 behält sein FIX.
- Für schwebende Körper zeigt der Guide die vertikale Körperbewegung. Drei Komponenten in at führen zu FIX statt zu einer unbemerkten Rückwärtsbewegung. Der korrigierte Entwurf 11 sinkt 42 cm.
- Gleichsinnige gepaarte Schwanzbewegungen und bodennahe, aber nicht aufsetzende Tentakel melden die gemessene Bewegung mit REVIEW. Eine bewusste Geste bleibt möglich. Die geänderten Entwürfe 10 und 12 pendeln gegenläufig bzw. erreichen zwei geprüfte Bodenkontakte mit minimal rund 1 mm Abstand.
- Ebene Auflagen erhalten eine zusätzliche Obergrenze von 3 mm für die Eindringtiefe. Bei gekrümmten Objekten bleibt die vorherige harte Prüfung erhalten. Kleinere Eindringtiefen oberhalb 3 mm werden zusätzlich als REVIEW ausgewiesen. Eine pauschal harte 3-mm-Grenze hatte vier bestehende Tests gebrochen, unter anderem weil der Planer einen besseren Umweg verworfen hatte. Der Guide testet jetzt auch seitliche Anfahrten von Tentakeln.

## Vier Gegenproben auf 4933876

Zweiter unabhängiger Designer, vier weitere frische Agenten, parallele Testsuite. Zeitwerte sind durch CPU-Auslastung beeinflusst. Zwei Ansichten je sieben Bilder plus Messungen wie im ersten Durchlauf. Keine weiteren auffälligen Gleitfehler oder Knicke.

| Nr. | CLI + Schreiben | Änderungen | Tokens ohne Cache | s | Ergebnis |
|---|---:|---:|---:|---:|---|
|13 Luftqualle |3+1|0|1424|18|READY, erfüllt. Von 1,30 m auf 2,305 m und zurück. Fäden wenig bewegt.|
|14 Trommler |11+3|2|5790|45|Zwei Schläge erkennbar. Ein Zwischenstand erhielt READY trotz 2,5 cm Spalt. Der Endstand meldet 1,8 cm Kollision, trotz bestandener Kontaktbedingungen. Die reale Eindringtiefe ist durch diesen Kollisionswert allein nicht bewiesen.|
|15 Schnabel |3+1|0|1447|19|READY, erfüllt. Kleine und große Kugel in der richtigen Reihenfolge mit 0,9 bzw. 1 mm Abstand.|
|16 Polyp |3+1|0|1375|15|READY, greift in die richtige Richtung, aber auch im nächsten Bildpunkt 3,6 mm Abstand zur Kugel. Kein sicherer Kontakt.|

3/4 ohne Korrektur, 2/4 eindeutig im ersten Versuch erfüllt. 26 Schritte, 10036 ungecachte Tokens, 97 kumulierte Sekunden. Keine Hochrechnung auf andere Modelle. Der Trommler ähnelt thematisch Aufgabe 1, verlangt jedoch Kontakt der beiden bewegten Enden miteinander.

## Nach der Gegenprobe

Die 16 Entwürfe wurden mit dem geänderten Tool erneut geprüft, ohne sie durch Agenten neu schreiben zu lassen. Die neue Messung verlangt bei punktuellen oder zeitlich festgelegten Spitzenkontakten oberhalb von 3 mm innerhalb der Standardtoleranz eine Entscheidung. Das betrifft den Polypen sowie den Zwischenstand des Trommlers. Explizite Toleranzen bleiben maßgeblich. Eine strengere Vorgabe von 0,3 cm ergibt beim Polypen FIX. Für den Trommler reichte im separaten Nachversuch eine Änderung von ±4 auf ±4,1 cm. Beide Kontakte bestehen mit explizit 0,3 cm und ohne HIT. Keine dieser Nacharbeiten zählt als blinder Erfolg.

| Erneute Prüfung der unveränderten RIGs | Nummern |
|---|---|
| READY | 1–5, 7–9, 13, 15 |
| REVIEW | 10, 12, 16 |
| FIX | 6, 11, 14 |

Offen bleiben insbesondere die automatische präzise Annäherung zweier bewegter Oberflächen, die exakte Streckgrenze bei gekrümmten Ketten und die breit anwendbare Unterscheidung zwischen Absicht und Fehler. Die neuen Richtungshinweise prüfen Schwanzpaare und die Bodenhinweise stationäre Tentakel, keine beliebige Bewegungssemantik. Bildfolgen sind Stichproben, die Vertexmessungen keine vollständige kontinuierliche Flächenprüfung.

## Dateien

Im Testpaket enthalten die Nummernordner jeweils Ausgangsmodell, Agentenentwurf, Export, nummerierte Originalausgaben, s.png und audit.json. recheck.log ist die spätere Prüfung. replay ist der neu berechnete Kran, r10, r11, r12 und r14 sind separate Korrekturen. Im Repo erzeugen node bench/unseen/models.mjs und node bench/unseen/extra.mjs die Ausgangsmodelle unter out/u. Weitere Befehle stehen in BASELINE.md. usage.json enthält je Agent die kumulierten Zähler vor der Abschlussantwort, full einschließlich Bericht ohne Cache-Treffer. Die Zählung bezieht sich auf Agentenarbeit, ohne Designer und Auswertung.

Validiert auf 6adba7d mit node --test --test-reporter=spec. Alle 517 Tests bestanden, davon sechs neue Regressionstests. node bin/animscribe.js check examples/pick_up.rig meldet Walk, Stand, Pick und Tidy_up jeweils OK.
