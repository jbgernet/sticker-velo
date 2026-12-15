# Trace Sticker Story

Petite webapp qui transforme le fichier **GPX ou FIT** d'une sortie vélo en **sticker PNG transparent** (titre, date, trace, distance, temps, dénivelé) à poser sur une photo dans une story Instagram. Elle exporte aussi la trace seule en SVG pour Canva.

Tout se passe dans le navigateur : le fichier GPX/FIT n'est jamais envoyé sur un serveur, pas d'IA à l'usage. Seule exception, sur demande : le bouton « Chercher les villes » envoie le rectangle de la zone (pas la trace) au service Overpass d'OpenStreetMap.

## Fonctions
- Sticker PNG transparent : titre, date, trace, villes (point + nom), profil de dénivelé, distance, temps, dénivelé, puissance moyenne (champs à cocher).
- Image des records de puissance (3 s à 2 h, durées à cocher) si le fichier contient la puissance.
- Trace seule en SVG pour Canva.

## Utilisation
1. Ouvrir l'app (sur iPhone : Safari > Partager > « Sur l'écran d'accueil » pour l'installer).
2. Charger un fichier `.gpx`, `.fit` ou `.fit.gz`.
3. Ajuster le titre, les chiffres, la police, la couleur.
4. « Sticker PNG » > Enregistrer l'image, puis l'ajouter à la story avec le sticker Photo.

## Hébergement
Site statique servi par GitHub Pages (branche `main`, dossier racine).
