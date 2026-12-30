# Trace Sticker Story

Petite webapp qui transforme le fichier **GPX ou FIT** d'une sortie vélo en **sticker PNG transparent** (titre, date, trace, distance, temps, dénivelé) à poser sur une photo dans une story Instagram.

Tout se passe dans le navigateur : le fichier GPX/FIT n'est jamais envoyé sur un serveur, pas d'IA à l'usage. Seule exception, sur demande : le bouton « Chercher les villes traversées » envoie le rectangle de la zone (pas la trace) au service Overpass d'OpenStreetMap.

## Fonctions
- 5 modèles : Simple, Ascension, Ascension + col, Entraînement, Entraînement + effort. Seuls ceux que le fichier permet sont proposés.
- Titre, sous-titre, couleur, chiffres à cocher et modifiables.
- « Plus d'options » : villes, montées, meilleurs efforts, coloration de la trace, profil, couleur du texte, relief (ombre ou contour), police, épaisseur.

## Utilisation
1. Ouvrir l'app (sur iPhone : Safari > Partager > « Sur l'écran d'accueil » pour l'installer).
2. « Choisir ma sortie » : un fichier `.gpx`, `.fit` ou `.fit.gz`.
3. Choisir un modèle, ajuster le titre, la couleur, les chiffres.
4. « Télécharger le sticker » > Enregistrer l'image, puis l'ajouter à la story avec le sticker Photo.

## Hébergement
Site statique servi par GitHub Pages (branche `main`, dossier racine).
