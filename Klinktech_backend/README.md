# Klink Tech — Backend de paiement (Vercel + CamPay)

Backend serverless minimal pour déclencher des paiements Mobile Money (MTN / Orange)
via CamPay, destiné à être appelé depuis `login.html` du portail Hotspot.

## 📁 Structure du dossier (obligatoire pour Vercel)

```
klinktech-backend/
├── api/
│   ├── pay.js       → POST /api/pay      (déclenche le Push USSD)
│   └── status.js    → GET  /api/status   (vérifie le statut du paiement)
├── package.json
├── vercel.json
├── .env.example
└── README.md
```

Vercel détecte automatiquement tout fichier `.js` placé dans `/api` et le
transforme en endpoint HTTP. Aucune configuration de serveur Express n'est
nécessaire.

## 🚀 Déploiement

1. Créez un compte gratuit sur [vercel.com](https://vercel.com) (connectez-vous avec GitHub).
2. Poussez ce dossier dans un dépôt GitHub (ex: `klinktech-backend`).
3. Sur Vercel : **New Project** → importez le dépôt → **Deploy**.
4. Une fois déployé, allez dans **Settings > Environment Variables** et ajoutez :
   - `CAMPAY_APP_USERNAME`
   - `CAMPAY_SECRET_KEY`
   - `CAMPAY_ENV` (`demo` pour tester, `production` une fois prêt)
5. Redéployez le projet (Vercel le fait automatiquement après ajout des variables,
   sinon cliquez sur **Redeploy**).
6. Votre API est disponible à :
   `https://votre-projet.vercel.app/api/pay`
   `https://votre-projet.vercel.app/api/status?reference=...`

## 🔗 Connexion avec login.html

Dans `login.html`, remplacez la zone SIMULÉE de la fonction `processPayment()`
par un vrai appel réseau :

```javascript
function processPayment(amount, operator, phoneNumber) {
  fetch("https://votre-projet.vercel.app/api/pay", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ amount, operator, phoneNumber })
  })
  .then(res => res.json())
  .then(data => {
    if (data.success) {
      // Paiement envoyé (PENDING) → on interroge le statut toutes les 3s
      pollPaymentStatus(data.reference);
    } else {
      onPaymentError(data.message);
    }
  })
  .catch(() => onPaymentError("Erreur de connexion au serveur de paiement."));
}

function pollPaymentStatus(reference) {
  const interval = setInterval(() => {
    fetch(`https://votre-projet.vercel.app/api/status?reference=${reference}`)
      .then(res => res.json())
      .then(data => {
        if (data.status === "SUCCESSFUL") {
          clearInterval(interval);
          onPaymentSuccess("VOTRE_TICKET_GENERE"); // à remplacer par la génération réelle du ticket
        } else if (data.status === "FAILED") {
          clearInterval(interval);
          onPaymentError("Le paiement a été refusé ou annulé.");
        }
        // sinon: toujours "PENDING", on continue à interroger
      });
  }, 3000);

  // Sécurité : arrêter le polling après 90 secondes si rien ne se passe
  setTimeout(() => clearInterval(interval), 90000);
}
```

## 🎫 Génération du ticket Hotspot après paiement confirmé

Ce backend ne génère pas encore de ticket Hotspot automatiquement — il ne fait
que confirmer le paiement. Deux options pour la suite :

- **Option simple** : maintenir une base de tickets pré-générés (ex: table
  Google Sheets ou base de données) et en attribuer un dès que le statut est
  `SUCCESSFUL`, dans `/api/status.js` ou via un webhook CamPay.
- **Option avancée** : appeler l'API RouterOS du routeur MikroTik (REST API,
  disponible depuis RouterOS 7+) depuis le backend Vercel pour créer un
  utilisateur Hotspot à la volée, avec le profil correspondant au forfait payé.

## ⚠️ Sécurité

- Les clés CamPay ne doivent **jamais** apparaître dans `login.html` ou tout
  autre fichier exposé au navigateur — uniquement dans les variables
  d'environnement Vercel.
- Utilisez `CAMPAY_ENV=demo` tant que vous testez, pour éviter tout
  débit réel de vos clients.
