# IA gratuites sans compte : ce qui est déjà branché

L’application peut répondre sans aucun abonnement grâce à des services d’IA **réellement gratuits, sans compte ni clé**, connectés dans chacune de vos instances OmniRoute.

## Ce qui est disponible

| Service | Pour quoi faire | Limite (par adresse Internet de ce PC) |
|---|---|---|
| **Kilo Gateway** | discussion (Nemotron 3 Super 120B, sélection automatique « kilo-auto/free ») | 200 demandes par heure |
| **OVHcloud AI Endpoints** | discussion (Llama 3.3 70B, gpt-oss-120b, Qwen 3.5 397B, Mistral), **analyse d’images** (Qwen2.5-VL), **images** (Stable Diffusion XL), **transcription** (Whisper) | 2 demandes par minute et par modèle |
| **UncloseAI** | discussion (un modèle Qwen), plus lent | non publiée |

Les limites valent pour l’ordinateur entier : toutes les instances les partagent. Quand l’une est atteinte, l’application passe automatiquement à un autre modèle ou à une autre ressource.

## Où le voir

- **Paramètres › OmniRoute › Fournisseurs gratuits sans compte** : état dans chaque instance, bouton pour (re)connecter.
- **Paramètres › Centre de contrôle** : carte 🆓 (connexions actives, anomalies).
- Sous une réponse : « fournisseur réel » indique le service qui a répondu.

## À savoir

- Ces services reçoivent le texte (et les images jointes) de vos demandes : **n’y envoyez rien de confidentiel**. La discussion éphémère empêche les traces sur votre ordinateur et dans OmniRoute, pas chez le service.
- Les images d’OVHcloud sont **carrées** (1024 × 1024) : pour une bannière ou un fond d’écran de téléphone, un autre moteur est essayé d’abord.
- Pour plus de quotas, créez vous-même des comptes gratuits (Pollinations, NVIDIA, Gemini…) : liste et démarche dans `ACTIONS-MANUELLES-FOURNISSEURS.md`.
