Hybrid-Karten, Version 3 (aufgebaut auf hybrid_v2_multi)

index.html   Seite
app.js       Oberfläche, Speichern, Export
engine.js    Bildberechnung und Einschätzung der Entfernungen
ideas.js     Wortpaar-Ideen je Sprache (hier eigene Paare ergänzen)
i18n.js      Texte in Deutsch, Englisch, Französisch, Spanisch
thumbs/      kleine Vorschaubilder der Hintergründe

Neuer Hintergrund: Bild hier ablegen, ein kleines Bild (168 x 118 px) mit gleichem
Namen in thumbs/ ablegen und den Dateinamen in app.js bei BACKGROUNDS eintragen.

Lokal testen: im Ordner "python -m http.server" starten und http://localhost:8000 öffnen.
Direkt per Doppelklick geöffnet funktioniert die Vorschau, der Export aber nicht.
