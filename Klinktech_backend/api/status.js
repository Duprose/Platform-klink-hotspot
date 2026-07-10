/**
 * =============================================================================
 * KLINK TECH — VÉRIFICATION DU STATUT D'UNE TRANSACTION CAMPAY
 * =============================================================================
 * Fichier : /api/status.js
 * Endpoint résultant : https://votre-projet.vercel.app/api/status?reference=XXX
 *
 * Utilisé par le frontend (login.html) pour "poller" toutes les 3-5 secondes
 * après l'envoi du Push USSD, jusqu'à obtenir SUCCESSFUL ou FAILED.
 * =============================================================================
 */

const CAMPAY_BASE_URL =
  process.env.CAMPAY_ENV === "production"
    ? "https://www.campay.net"
    : "https://demo.campay.net";

async function getCamPayToken() {
  const response = await fetch(`${CAMPAY_BASE_URL}/api/token/`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      username: process.env.CAMPAY_APP_USERNAME,
      password: process.env.CAMPAY_SECRET_KEY,
    }),
  });
  if (!response.ok) throw new Error("Échec d'authentification CamPay.");
  const data = await response.json();
  return data.token;
}

export default async function handler(req, res) {
  if (req.method !== "GET") {
    return res.status(405).json({ success: false, message: "Méthode non autorisée." });
  }

  const { reference } = req.query;

  if (!reference) {
    return res.status(400).json({ success: false, message: "Paramètre 'reference' manquant." });
  }

  try {
    const token = await getCamPayToken();

    const response = await fetch(`${CAMPAY_BASE_URL}/api/transaction/${reference}/`, {
      method: "GET",
      headers: { Authorization: `Token ${token}` },
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.message || "Impossible de récupérer le statut.");
    }

    // data.status vaut typiquement : "PENDING", "SUCCESSFUL", ou "FAILED"
    return res.status(200).json({
      success: true,
      status: data.status,
      reference: data.reference,
      amount: data.amount,
      operator: data.operator,
    });
  } catch (error) {
    console.error("Erreur de vérification de statut:", error);
    return res.status(500).json({
      success: false,
      message: error.message || "Erreur lors de la vérification du statut.",
    });
  }
}

/**
 * NOTE SUR LES WEBHOOKS (alternative recommandée en production) :
 * Plutôt que de faire du polling, CamPay peut envoyer directement une
 * notification (webhook) à une URL de votre choix dès que le paiement est
 * confirmé. Configurez cette URL dans votre tableau de bord CamPay, par
 * exemple : https://votre-projet.vercel.app/api/webhook
 * et créez un fichier /api/webhook.js qui reçoit et traite cette notification
 * (ex: générer le ticket Hotspot et l'envoyer par SMS au client).
 */
