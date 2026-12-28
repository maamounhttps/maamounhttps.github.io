/** French texts. This file is the reference: every other language must have the same keys. */
export const fr = {
  'language.switch': 'English',
  'skip': 'Aller au contenu',
  'loading': 'Chargement…',
  'retry': 'Réessayer',
  'offline': 'Vous êtes hors ligne. Vérifiez votre connexion.',

  'footer.independent':
    'Projet étudiant indépendant. Ce site n’est pas un site officiel de l’université.',

  'signIn.title': 'Les documents de la classe, bien rangés',
  'signIn.description':
    '{app} rassemble les cours, TD, TP, examens et résumés de la classe L1 LCS dans des dossiers clairs. Chaque document proposé est vérifié avant d’être publié.',
  'signIn.button': 'Se connecter avec Google',
  'signIn.busy': 'Ouverture de Google…',
  'signIn.membersOnly': 'Les documents sont réservés aux membres de la classe.',

  'problem.title': 'Connexion impossible',
  'problem.cancelled': 'La connexion a été annulée. Vous pouvez réessayer.',
  'problem.failed': 'La connexion n’a pas abouti. Réessayez dans ce même navigateur.',
  'problem.network': 'Le serveur ne répond pas. Vérifiez votre connexion, puis réessayez.',

  'unreachable.title': 'Serveur injoignable',
  'unreachable.text':
    'Votre session n’a pas pu être vérifiée. Vérifiez votre connexion, puis réessayez.',

  'account.signOut': 'Se déconnecter',
  'account.signOutFailed': 'La déconnexion a échoué. Vérifiez votre connexion, puis réessayez.',

  'home.title': 'Accueil',
  'home.signedInAs': 'Connecté avec {email}',
  'home.emptyTitle': 'Aucune matière pour le moment',
  'home.emptyText': 'La bibliothèque n’est pas encore ouverte.',

  'notFound.title': 'Page introuvable',
  'notFound.text': 'Cette adresse ne correspond à aucune page.',
  'notFound.back': 'Retour à l’accueil',
}

export type MessageKey = keyof typeof fr
export type Messages = Record<MessageKey, string>
