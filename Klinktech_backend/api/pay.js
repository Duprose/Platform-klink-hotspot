/**
 * =============================================================================
 * KLINK TECH — API DE PAIEMENT MOBILE MONEY (CamPay)
 * =============================================================================
 * Fichier : /api/pay.js
 * Déploiement : Vercel Serverless Function
 * Endpoint résultant : https://votre-projet.vercel.app/api/pay
 *
 * RÔLE :
 * Reçoit une requête POST depuis login.html (amount, operator, phoneNumber),
 * demande un jeton d'accès à CamPay, puis déclenche un Push USSD Mobile Money
 * (MTN ou Orange) vers le téléphone du client pour valider le paiement.
 *
 * SÉCURITÉ :
 * - Les identifiants CamPay ne sont JAMAIS écrits en dur ici : ils viennent
 *   des variables d'environnement Vercel (process.env...), configurées dans
 *   Vercel > Project Settings > Environment Variables.
 * - Ce fichier tourne côté serveur uniquement (jamais exposé au navigateur).
 * =============================================================================
 */

// URL de base de l'API CamPay.
// - Environnement de TEST (bac à sable)  : https://demo.campay.net
// - Environnement de PRODUCTION          : https://www.campay.net
// Bascule automatiquement via la variable d'environnement CAMPAY_ENV.
const CAMPAY_BASE_URL =
  process.env.CAMPAY_ENV === "production"
    ? "https://www.campay.net"
    : "https://demo.campay.net";

/**
 * Étape 1 — Obtenir un jeton d'accès (Bearer token) auprès de CamPay.
 * CamPay authentifie l'application (pas le client final) via un
 * "username" et "password" d'application, fournis dans votre tableau
 * de bord CamPay (Developers > App credentials).
 */
async function getCamPayToken() {
  const response = await fetch(`${CAMPAY_BASE_URL}/api/token/`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      username: process.env.CAMPAY_APP_USERNAME,
      password: process.env.CAMPAY_SECRET_KEY, // clé secrète de l'application CamPay
    }),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Échec d'authentification CamPay: ${errText}`);
  }

  const data = await response.json();
  return data.token; // jeton à utiliser en "Authorization: Token <token>"
}

/**
 * Étape 2 — Déclencher la collecte (Push USSD) sur le téléphone du client.
 * CamPay envoie une notification au client ; celui-ci valide avec son code
 * PIN Mobile Money pour confirmer le paiement.
 */
async function requestCollection(token, amount, phoneNumber) {
  // CamPay exige le numéro au format international sans "+" : 237XXXXXXXXX
  const formattedPhone = phoneNumber.startsWith("237")
    ? phoneNumber
    : `237${phoneNumber}`;

  const response = await fetch(`${CAMPAY_BASE_URL}/api/collect/`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Token ${token}`,
    },
    body: JSON.stringify({
      amount: String(amount),
      currency: "XAF",
      from: formattedPhone,
      description: "Achat forfait Internet - Klink Tech",
      external_reference: `KLINK-${Date.now()}`,
    }),
  });

  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.message || "La demande de paiement a été refusée par CamPay.");
  }

  return data; // contient notamment "reference", utile pour vérifier le statut ensuite
}

/**
 * Étape 3 (optionnelle mais recommandée) — Vérifier le statut réel de la
 * transaction avant de considérer le paiement comme confirmé.
 * CamPay répond immédiatement avec "reference" à l'étape 2, mais le
 * paiement lui-même n'est confirmé qu'après validation du PIN par le
 * client — d'où la nécessité de "poller" ce statut.
 */
async function checkTransactionStatus(token, reference) {
  const response = await fetch(`${CAMPAY_BASE_URL}/api/transaction/${reference}/`, {
    method: "GET",
    headers: { Authorization: `Token ${token}` },
  });

  if (!response.ok) {
    throw new Error("Impossible de vérifier le statut de la transaction.");
  }

  return response.json(); // { status: "PENDING" | "SUCCESSFUL" | "FAILED", ... }
}

/**
 * =============================================================================
 * HANDLER PRINCIPAL — point d'entrée de la fonction serverless Vercel
 * =============================================================================
 * Vercel appelle automatiquement "export default" pour toute requête vers
 * /api/pay. (req, res) sont fournis automatiquement, pas besoin d'Express.
 */
export default async function handler(req, res) {
  // Autorise uniquement les requêtes POST
  if (req.method !== "POST") {
    return res.status(405).json({ success: false, message: "Méthode non autorisée." });
  }

  try {
    const { amount, operator, phoneNumber } = req.body;

    // --- Validation basique des données reçues ---
    if (!amount || !operator || !phoneNumber) {
      return res.status(400).json({
        success: false,
        message: "Champs manquants : amount, operator et phoneNumber sont requis.",
      });
    }

    if (!/^6\d{8}$/.test(phoneNumber)) {
      return res.status(400).json({
        success: false,
        message: "Numéro de téléphone camerounais invalide (format attendu : 6XXXXXXXX).",
      });
    }

    if (!["MTN", "Orange"].includes(operator)) {
      return res.status(400).json({
        success: false,
        message: "Opérateur non reconnu. Valeurs acceptées : MTN, Orange.",
      });
    }

    // --- Déroulement du paiement ---
    const token = await getCamPayToken();
    const collection = await requestCollection(token, amount, phoneNumber);

    // À ce stade, le Push USSD a été envoyé. Le client doit valider sur
    // son téléphone. On renvoie la référence pour permettre un suivi
    // (polling côté frontend, ou webhook CamPay — voir README).
    return res.status(200).json({
      success: true,
      status: "PENDING",
      reference: collection.reference,
      message: "Push USSD envoyé. En attente de validation par le client.",
    });
  } catch (error) {
    console.error("Erreur de paiement CamPay:", error);
    return res.status(500).json({
      success: false,
      message: error.message || "Une erreur est survenue lors du traitement du paiement.",
    });
  }
}

/**
 * =============================================================================
 * ENDPOINT COMPLÉMENTAIRE — vérification du statut d'une transaction
 * =============================================================================
 * Fichier séparé recommandé : /api/status.js
 * (voir ce fichier dans le même dossier /api)
 * Le frontend l'appellera toutes les 3-5 secondes après avoir reçu la
 * "reference" ci-dessus, jusqu'à obtenir "SUCCESSFUL" ou "FAILED".
 * =============================================================================
 */
export { checkTransactionStatus, getCamPayToken };
