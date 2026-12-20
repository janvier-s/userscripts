# Userscripts

Scripts Tampermonkey de janvier-s. Ce dépôt est la source unique : chaque `git push` met à jour [Greasy Fork](https://greasyfork.org/en/users/1629905-janvier-s) (webhook), et Tampermonkey se met à jour depuis Greasy Fork quand le `@version` augmente.

| Script | Rôle |
| --- | --- |
| Axelor ↔ VS Code bridge | Modifier les champs de code Axelor dans VS Code (généré depuis [axelor-bridge](https://github.com/janvier-s/axelor-bridge)) |
| Axelor – Éditeur de code amélioré | Coloration Groovy, extraits de code |
| Axelor – Protection GhostText | Empêche GhostText d'effacer l'éditeur |
| Axelor – Restaurer les onglets après actualisation | Rouvre les onglets Axelor |
| AELF – Sélecteur biblique en grille | Sélecteur biblique sur aelf.org |
| Théophile Catalogue | Catalogue boutiques-theophile.com |

## Mettre à jour un script

1. Modifier le fichier et **augmenter `@version`**.
2. `git commit` puis `git push`. Greasy Fork récupère le fichier en quelques minutes.
3. Tampermonkey propose la mise à jour (Tableau de bord, « Rechercher des mises à jour »).

Le script du pont se régénère avec `npm run sync-userscript` dans le dépôt axelor-bridge.

Le webhook Greasy Fork est configuré sur ce dépôt (événement push).
