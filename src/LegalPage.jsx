import React from "react";

const sections = [
  {
    title: "1. Who operates NYX",
    body: [
      "NYX Creative Universe ("NYX", "we", "us" or "our") is a creative workspace for developing, researching, organising and producing digital content. The legal name of the person or entity operating NYX and a working privacy contact address must be published here before public launch."
    ]
  },
  {
    title: "2. Information we collect",
    body: [
      "Account information: information such as your email address and account identifiers when you create or sign in to an account.",
      "Content you provide: prompts, messages, project details, files, images, audio, video and other materials you choose to submit or save in NYX.",
      "Service and device information: basic technical, diagnostic and security information generated when the service is used, such as request logs, browser information and error details.",
      "Local storage: NYX may use browser storage on your device to remember interface preferences and conversation state."
    ]
  },
  {
    title: "3. How we use information",
    body: [
      "We use information to operate your account, provide creative and research features, save and retrieve your projects, respond to your requests, maintain security, troubleshoot errors and improve the service.",
      "When you ask NYX to use an AI or research feature, the relevant prompt, conversation context or search query may be sent to the service providers configured for that feature. Do not submit passwords, payment-card details or other information you do not want processed for that request."
    ]
  },
  {
    title: "4. Service providers",
    body: [
      "NYX relies on third-party infrastructure and service providers to operate features. Depending on the feature being used and the current configuration, these may include Supabase for authentication, database and file storage; AI model providers such as Groq or OpenRouter to generate responses; and search providers such as Tavily for requested research.",
      "Those providers process information as needed to provide their services under their own terms and privacy notices. NYX does not control the independent privacy practices of third-party services. We do not sell personal information."
    ]
  },
  {
    title: "5. Projects, files and conversations",
    body: [
      "Content you save to an account may be stored in NYX's cloud database or file storage so it can be accessed across sessions. Some interface state or conversations may also be stored locally on your device. Keep your own copies of important work.",
      "You should only upload content that you own or are authorised to use. You are responsible for ensuring that your uploads and instructions do not violate another person's privacy, intellectual property or other rights."
    ]
  },
  {
    title: "6. Social platform connections",
    body: [
      "NYX may offer connections to external platforms when the relevant integration has been implemented and approved. If you choose to connect an account or publish content through such an integration, NYX will use the information and permissions required to carry out the action you request. The external platform's terms and privacy policy also apply.",
      "A platform connection is not active merely because it is described as a planned feature. You will be asked to authorise a connection through the platform's own authorisation process before NYX can act on your behalf."
    ]
  },
  {
    title: "7. Sharing and disclosure",
    body: [
      "We may disclose information to the service providers described above, when you direct us to share or publish content, when required by law, or when reasonably necessary to protect the security, rights or safety of users and the service. We do not make your private projects public unless you choose a sharing or publishing action."
    ]
  },
  {
    title: "8. Retention and deletion",
    body: [
      "We keep information for as long as reasonably necessary to provide the service, maintain security, meet legal obligations and resolve disputes. Retention periods can vary by data type and by the provider storing it.",
      "You may request access, correction or deletion of personal information, subject to applicable law and legitimate retention requirements. A deletion request may need to cover account data, projects, uploaded files and information held by relevant service providers."
    ]
  },
  {
    title: "9. Security",
    body: [
      "We use reasonable technical and organisational measures intended to protect information. No internet service or method of storage is completely secure, and we cannot guarantee absolute security. You are responsible for keeping your sign-in credentials confidential and notifying us if you suspect unauthorised access."
    ]
  },
  {
    title: "10. Your choices and rights",
    body: [
      "Depending on where you live, you may have rights to request access to, correction of, deletion of, or restrictions on the processing of your personal information, and to raise a complaint with a relevant data protection authority. We will handle valid requests in accordance with applicable law."
    ]
  },
  {
    title: "11. Children",
    body: [
      "NYX is not designed for children who are not legally able to use the service under the laws that apply to them. We do not knowingly seek to collect personal information from children in violation of applicable law."
    ]
  },
  {
    title: "12. Changes to this policy",
    body: [
      "We may update this Privacy Policy as NYX changes. We will update the date below when changes are made. Continued use after an update means the revised policy applies to future use, to the extent permitted by law."
    ]
  },
  {
    title: "13. Contact and privacy requests",
    body: [
      "For privacy questions, data requests or support, contact: [ADD A WORKING NYX SUPPORT / PRIVACY EMAIL BEFORE PUBLIC LAUNCH]. Replace this placeholder with an email address that is monitored and can receive requests."
    ]
  }
];

export default function LegalPage({ type = "terms" }) {
  const isPrivacy = type === "privacy";
  const title = isPrivacy ? "Privacy Policy" : "Terms of Service";
  const intro = isPrivacy
    ? "This policy explains what information NYX handles, why it is used and the choices available to you."
    : "These terms govern your access to and use of NYX Creative Universe.";

  const terms = [
    ["1. Using NYX", "By accessing or using NYX, you agree to these Terms of Service. If you do not agree, do not use the service. You must be legally able to enter into a binding agreement under the laws that apply to you."],
    ["2. The service", "NYX provides creative workspaces and tools that may help you develop ideas, write, research, organise projects and work with digital media. Features may change, be unavailable or depend on third-party providers, account permissions, platform approvals or technical limits. We do not promise that every proposed or future feature is currently available."],
    ["3. Your account", "You are responsible for keeping your sign-in credentials secure and for activity carried out through your account. Provide accurate account information and tell us promptly if you believe your account has been accessed without permission."],
    ["4. Your content and ownership", "You retain the rights you already hold in the prompts, files, projects and other content you submit to NYX. You give NYX a limited permission to host, process, reproduce and transmit that content only as reasonably necessary to operate the features you request, maintain the service and protect its security. You confirm that you have the rights and permissions needed to submit and use your content."],
    ["5. AI-generated and research output", "AI-generated responses, suggestions, scripts, images, audio, video plans and research summaries may be inaccurate, incomplete, similar to material created for others or unsuitable for a particular purpose. Review outputs before relying on, distributing or publishing them. NYX does not guarantee that an output is unique, factually correct, cleared for commercial use or free of third-party rights."],
    ["6. Copyright, music and media rights", "You are responsible for obtaining the licences, permissions and releases required for music, footage, images, voices, performances, trademarks and other material you use. Public availability or an embeddable link does not itself grant permission to download, edit, reuse or publish another creator's work. Do not remove copyright notices or watermarks without authorisation."],
    ["7. External accounts and publishing", "Where an official third-party integration is available, you may be asked to connect an account and approve the requested action. You remain responsible for reviewing the content, caption, audience and destination before publication, and for complying with the third-party platform's terms, community rules and rights requirements. NYX cannot guarantee that a platform will accept, display or keep a post online."],
    ["8. Acceptable use", "You must not use NYX to break the law, infringe intellectual property or privacy rights, impersonate others, harass or threaten people, distribute malware, bypass security controls, interfere with the service, or misuse third-party platforms or their APIs. We may restrict access where reasonably necessary to protect users, the service or others."],
    ["9. Third-party services", "NYX may rely on external hosting, authentication, AI, search, storage and publishing services. Those services may have their own terms, availability limits, privacy policies and fees. We are not responsible for services that we do not operate."],
    ["10. Availability, changes and fees", "We aim to keep NYX available but do not guarantee uninterrupted or error-free operation. We may change, suspend or discontinue features for maintenance, security, legal or business reasons. If paid features or charges are introduced, applicable pricing will be shown before you are asked to pay."],
    ["11. Disclaimers", "To the extent permitted by law, NYX is provided on an "as available" basis without warranties that the service or its outputs will meet every requirement, be uninterrupted, or be error-free. Nothing in these terms excludes a right or protection that cannot lawfully be excluded."],
    ["12. Limitation of liability", "To the extent permitted by law, NYX is not liable for indirect, incidental, special or consequential loss, loss of profits, loss of data or business interruption arising from use of the service. Nothing in these terms limits liability where doing so would be unlawful."],
    ["13. Suspension and termination", "You may stop using NYX at any time. We may suspend or terminate access where you materially breach these terms, create a security or legal risk, or where we are required to do so. Any rights or obligations that by their nature should continue will survive termination."],
    ["14. Changes to these terms", "We may update these terms as the service evolves. We will revise the date below when changes are made. Continued use after an update means the revised terms apply to future use, to the extent permitted by law."],
    ["15. Contact", "Questions about these terms or the service: [ADD A WORKING NYX SUPPORT EMAIL BEFORE PUBLIC LAUNCH]. Replace this placeholder with an email address that is monitored."]
  ];

  const content = isPrivacy ? sections : terms.map(([title, body]) => ({ title, body: [body] }));

  return (
    <main className="nyx-legal-page">
      <header className="nyx-legal-header">
        <a className="nyx-legal-brand" href="/"><span className="nyx-legal-mark">✦</span> NYX</a>
        <a className="nyx-legal-home" href="/">Back to NYX</a>
      </header>
      <article className="nyx-legal-content">
        <p className="nyx-legal-eyebrow">NYX CREATIVE UNIVERSE</p>
        <h1>{title}</h1>
        <p className="nyx-legal-intro">{intro}</p>
        <p className="nyx-legal-date">Effective date: 30 November 2026</p>
        <div className="nyx-legal-notice">
          This page contains NYX's current policy text. Before public launch, the operator must replace the contact-email placeholder with a working address and confirm that the descriptions match the live service and its data practices.
        </div>
        {content.map((section) => (
          <section className="nyx-legal-section" key={section.title}>
            <h2>{section.title}</h2>
            {section.body.map((paragraph, index) => <p key={index}>{paragraph}</p>)}
          </section>
        ))}
        <nav className="nyx-legal-switch" aria-label="Legal pages">
          <a href="/terms" aria-current={!isPrivacy ? "page" : undefined}>Terms of Service</a>
          <a href="/privacy" aria-current={isPrivacy ? "page" : undefined}>Privacy Policy</a>
        </nav>
      </article>
      <footer className="nyx-legal-footer">© 2026 NYX Creative Universe</footer>
    </main>
  );
}
