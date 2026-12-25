<#--
  Thème de connexion Architecto — gabarit split-screen.
  Gauche : formulaire (fond clair). Droite : panneau de marque (fond noir + motif).
  Redéfinit la macro registrationLayout appelée par toutes les pages héritées
  (login.ftl, login-reset-password.ftl, login-update-password.ftl, etc.).
-->
<#--
  Logo officiel Architecto : pastille arrondie vert de marque (#87e64b) + glyphe
  « compas d'architecte » encré (#171717). Repris de frontend/build/icon.svg.
-->
<#macro acLogo>
  <svg class="ac-logo" viewBox="0 0 40 40" width="34" height="34"
       xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
    <rect x="0" y="0" width="40" height="40" rx="9" fill="#87e64b"/>
    <g transform="translate(10 10) scale(0.8333)" fill="none" stroke="#171717"
       stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
      <path d="m12.99 6.74 1.93 3.44"/>
      <path d="M19.136 12a10 10 0 0 1-14.271 0"/>
      <path d="m21 21-2.16-3.84"/>
      <path d="m3 21 8.02-14.26"/>
      <circle cx="12" cy="5" r="2"/>
    </g>
  </svg>
</#macro>

<#macro registrationLayout bodyClass="" displayInfo=false displayMessage=true displayRequiredFields=false>
<!DOCTYPE html>
<html class="${properties.kcHtmlClass!}"<#if realm.internationalizationEnabled> lang="${locale.currentLanguageTag}"</#if>>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow">
  <title>${msg("loginTitle",(realm.displayName!'Architecto'))}</title>
  <link rel="icon" type="image/svg+xml" href="${url.resourcesPath}/img/favicon.svg">
  <#if properties.styles?has_content>
    <#list properties.styles?split(' ') as style>
      <link href="${url.resourcesPath}/${style}" rel="stylesheet">
    </#list>
  </#if>
</head>
<body class="ac-body ${bodyClass}">
  <div class="ac-shell">

    <#-- ─────────────── Panneau gauche : formulaire ─────────────── -->
    <main class="ac-left">
      <div class="ac-left-inner">

        <a class="ac-brand ac-brand--ink" href="#" aria-label="Architecto">
          <@acLogo/>
          <span class="ac-brand-name">Architecto</span>
        </a>

        <section class="ac-card">
          <header class="ac-head">
            <h1 class="ac-title"><#nested "header"></h1>
          </header>

          <#-- Alertes (succès / info / avertissement / erreur) -->
          <#if displayMessage && message?? && message.summary?has_content
               && (message.type != 'warning' || !isAppInitiatedAction??)>
            <div class="ac-alert ac-alert--${message.type}" role="alert">
              <span class="ac-alert-text">${kcSanitize(message.summary)?no_esc}</span>
            </div>
          </#if>

          <#if displayRequiredFields>
            <div class="ac-required-note"><span class="ac-req">*</span> ${msg("requiredFields")}</div>
          </#if>

          <div class="ac-form">
            <#nested "form">
          </div>

          <#if displayInfo>
            <div class="ac-info">
              <#nested "info">
            </div>
          </#if>

          <#nested "socialProviders">
        </section>

        <footer class="ac-foot">
          <span class="ac-copy">&copy; ${.now?string('yyyy')} Architecto</span>
          <#if realm.internationalizationEnabled && locale?? && locale.supported?size gt 1>
            <nav class="ac-locale" aria-label="language">
              <#list locale.supported as l>
                <a href="${l.url}" class="ac-locale-link<#if l.languageTag == locale.currentLanguageTag> is-active</#if>">${l.label}</a>
              </#list>
            </nav>
          </#if>
        </footer>

      </div>
    </main>

    <#-- ─────────────── Panneau droit : marque ─────────────── -->
    <aside class="ac-right" aria-hidden="true">
      <div class="ac-right-pattern"></div>
      <div class="ac-right-brand">
        <@acLogo/>
        <span class="ac-right-name">Architecto</span>
        <span class="ac-right-sub">AI Software Architect</span>
      </div>
    </aside>

  </div>

  <#-- Scripts hérités du thème parent (dont la bascule d'affichage du mot de passe) -->
  <#if properties.scripts?has_content>
    <#list properties.scripts?split(' ') as script>
      <script type="text/javascript" src="${url.resourcesPath}/${script}"></script>
    </#list>
  </#if>
  <#if scripts??>
    <#list scripts as script>
      <script type="text/javascript" src="${script}"></script>
    </#list>
  </#if>
</body>
</html>
</#macro>
