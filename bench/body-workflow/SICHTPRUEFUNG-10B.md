# Sichtprüfung zu BLINDTEST-10B

Nachgerechnet aus den Protokollen in Blindtest-10B.zip und Blindtest-10.zip. Schritte, CLI-Aufrufe, Tokens und Sekunden stimmen mit dem Bericht überein (o200k_base, LF: 24185 und 6802). Alle 505 Tests von 1c68c83 bestehen auch unter Linux.

`check` meldete alle elf Clips als fertig. Auf den Bildern und in den Messungen waren vier davon es nicht.

| Clip | Was zu sehen oder zu messen war | Ursache | Jetzt |
|---|---|---|---|
| Laufroboter | Steht 0,65 s, während der Rumpf gleitet, dann je Bein ein Satz von 1 m. `check` nannte 2 Schritte je Bein | Das Sparen winziger Schritte ließ von zwei Schritten einen übrig. Schon in 0.59 so | Zwei Schritte je Bein, höchstens 66 cm. Gezählt wird, was er wirklich geht |
| Schlange | Knickt beim Aufrichten um 66° am ersten Gelenk, der Kopf schaut zur Seite | Kreisbogen statt Schlangenlinie | 21° am ersten Gelenk, der Kopf schaut nach vorn. Ab acht Gliedern |
| Taster | 1,6 bis 1,7 mm im Knopf | Nachführung auf 6 mm begrenzt, gebraucht wurden 8,6 | 0,8 bis 0,9 mm darüber |
| Oktopus | 1,4 bis 2,5 mm Abstand | Ziel auf Millimeter gerundet, Export je Gelenk zu grob | 0,9 bis 1,0 mm |

Die übrigen sieben Clips passen zum Auftrag. Der Sprung des Flossentiers und die Drohung des Greifs sind die besten.

## Guide

- Jede Vorlage wird vor der Ausgabe als Clip gerechnet und geprüft. Ausgegeben wird der erste Entwurf ohne Befund. Das kostet 0,2 bis 1 s je Aufruf und keine Tokens.
- Für Körper ohne Beine nennt er, wie weit die Spitze in drei Höhen nach vorn kommt. Bei der Schlange sind das 34 Tokens mehr.
- Bei mehreren Objekten nimmt er das nächste und nennt die übrigen. `animscribe guide model.glb NAME` wählt ein anderes.
- `REACH` nennt bei Körpern ohne Beine, die am Platz bleiben, für alle betroffenen Zeilen den erreichbaren Ort.

Gegenprobe an sechs Körpern, die im Blindtest nicht vorkamen (Hüpfer, Kran, Qualle, Raupe, Skorpion, Stelzvogel): Die unveränderte Vorlage besteht `check` bei allen sechs, mit 1c68c83 bei vier. Für die zehn Aufträge des Blindtests bleiben die Vorlagen gleich.

## Was die 90 % nicht sagen

Vier der elf Clips hatten `expect`-Zeilen. Bei den anderen sieben prüft `check` nur die Technik, nicht den Auftrag. Beim Taster ist die Lösung bis auf zwei Zeiten und `mech` die Vorlage. Der Ablauf ist mit den Änderungen hier nicht neu mit Agenten gemessen.

200 Hindernis-Szenen (Seed 58173): mit 1c68c83 und jetzt je 182 ohne Befund, keine Szene schlechter.
