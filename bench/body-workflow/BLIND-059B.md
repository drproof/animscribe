# Zweiter Blindtest mit dem Dreibein

Vergleich von 6c7e6d1 und 0c20770. Je ein Agent ohne übernommenen Chatverlauf, gleiche Aufgabenstellung und identisches tripod.glb. Der Auftrag enthielt keine Schrittvorgabe. Beide sollten mit AnimScribe zwei Clips liefern, einmal schwerfällig und einmal verspielt. Das Dreibein läuft zur Frucht, berührt mit dem Rüssel 0,3 Sekunden die Oberseite und hebt ihn an.

| Messwert | Vorher | Jetzt |
|---|---:|---:|
| Arbeitsschritte | 8 | 5 |
| CLI-Aufrufe | 6 | 4 |
| Nachträgliche Änderungen an der RIG | 2 | 0 |
| Befunde im ersten check | 2 | 0 |
| Zeit bis zum Exportaufruf, ca. | 32 s | 25 s |
| CLI-Zeichen, LF | 4.276 | 3.234 |
| CLI-Tokens, o200k_base | 1.592 | 1.068 |
| Kumulierte Modell-Tokens bis zum Exportaufruf | 98.767 | 63.997 |
| Davon Cache-Treffer | 91.349 | 60.258 |
| Ohne Cache-Treffer, inklusive generierter Tokens | 7.418 | 3.739 |
| Ohne Cache-Treffer, einschließlich Abschlussbericht | 8.591 | 4.630 |

Die vier Aufrufe waren guide, guide body tripod.glb, check und export mit --keep --verify. Das Schreiben der einzigen RIG-Fassung zählt separat, obwohl es mit check in einem Shell-Aufruf erfolgte. Die Messpunkte entstammen der Verbrauchsstatistik des jeweiligen Unteragenten. Sie enthalten Systemkontext. Die Cache-Nutzung war schon beim Start verschieden. Die Differenz ist keine Kostenprognose. Die CLI-Tokens zählen nur die einzelnen Ausgaben mit normalisierten Zeilenenden.

## Gegenprobe

Der neue Entwurf [blind-059b.rig](blind-059b.rig) erzeugt auf 6c7e6d1 in Playful Sprünge von 24° und 22° bei 0,47 s und 0,90 s. Jetzt werden bei gleicher Gangdauer von 1,35 s zwei statt drei Schritte je Bein gewählt. Ebenso besteht der unveränderte Erstentwurf des ersten Blindtests. Ein neuer Gang wird nur bei bestandenem check übernommen. Fest vorgegebene Schrittfrequenz, Schrittlänge und einzelne Schritte bleiben erhalten.

Bei einer Zeitreparatur folgt ein exakt passendes Berührungsfenster der benannten Zielpose und ihrer Haltezeit. Für absolute Zeitvorgaben dient z. B. `expect head.tip touches Fruit 1.85-2.15 fixed`. Ein neuer MISS verhindert die Übernahme der Reparatur.

Für .top wird die sichtbare Haut am letzten Kettenglied gegen die Oberseite des Objekts gemessen und der Zielpunkt nachgeführt. Auf dem wieder geöffneten GLB ergeben sich bei 19 Stichproben je Kontaktfenster folgende Abstände der nächsten Hautpunkte zur Frucht.

| Clip | Zeitfenster | Abstand | Endhöhe der Spitze |
|---|---|---:|---:|
| Heavy | 2,9–3,2 s | 0,98–1,24 mm | 83,6 cm |
| Playful | 1,85–2,15 s | 0,65–1,20 mm | 90,4 cm |

Keine der geprüften Hautproben lag im Objekt. Die Reserve von etwa 1 mm vermeidet Eindringen nach der GLB-Kompression. Das ist eine Stichprobenmessung, keine Garantie exakten Kontakts zwischen den Frames. Bei mehr als 6000 Dreiecken dient die Oberkante der Bounding Box als Näherung. Die Stilwirkung wurde nicht unabhängig bewertet.

Alle 503 Tests bestanden, darunter vier neue Tests. Die Prüfausgaben für pick_up.rig, cat.rig, dog.rig und horse.rig waren mit 6c7e6d1 identisch.

## Reproduktion in PowerShell

```powershell
node bench/body-workflow/fixtures.mjs
Copy-Item bench/body-workflow/blind-059b.rig out/workflow/blind-059b.rig
node bin/animscribe.js check out/workflow/blind-059b.rig
node bin/animscribe.js export out/workflow/blind-059b.rig --keep --verify -o out/workflow/blind-059b.glb
node bench/body-workflow/contact-audit.mjs out/workflow/blind-059b.rig out/workflow/blind-059b.glb
node --test test/body-agent.test.js
```
