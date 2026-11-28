# Anniversary Website

Die veröffentlichte Website in `docs/` ist verschlüsselt.

- Inhalte bearbeiten: in `src/` (Seiten, Fotos in `src/photos/`). Neue Fotos auch in `preloader.js` eintragen.
- Neu bauen: `node tools/build.mjs` und das Passwort eingeben, dann `docs/` committen und pushen.
- Lokal ansehen: `python3 -m http.server 8000 --directory docs`, dann http://localhost:8000
- `src/` und `Pictures/` sind nicht in Git. Bitte selbst sichern.
- Das Passwort gehört nie in eine Datei im Repository.
