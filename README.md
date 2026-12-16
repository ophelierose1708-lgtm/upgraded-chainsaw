# Maison Cacao — boutique de vases en chocolat

Site e-commerce de démonstration avec catalogue, configurateur 3D interactif, image personnalisée et panier local.

## Lancer le site

Le projet utilise des modules Three.js chargés depuis jsDelivr et doit être servi en HTTP (pas ouvert directement en `file://`). Sous Windows, depuis ce dossier :

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\serve.ps1
```

Ouvrir ensuite <http://localhost:8000>. Pour choisir un autre port : `.\serve.ps1 -Port 8080`. Une connexion Internet est requise pour Three.js et les polices web.

## Modèle 3D de référence

Le modèle OBJ fourni est livré dans `assets/` et sélectionné par défaut dans le configurateur. Une version GZIP est utilisée par le site pour rester sous la limite d'envoi des fichiers GitHub ; le navigateur la décompresse localement. Les autres silhouettes sont générées avec Three.js. L'image du client est convertie en motif monochrome puis projetée sur la surface 3D, directement dans le navigateur ; elle n'est envoyée à aucun serveur.

Le panier et le paiement sont des démonstrations côté navigateur ; aucun paiement ni commande réelle n'est traité.
