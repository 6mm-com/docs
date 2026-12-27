import { fileURLToPath } from "node:url";
import { readFileSync, realpathSync } from "node:fs";
import { projectRoot, translationPath } from "./documentation-config.mjs";
import { listDocumentationFiles } from "./documentation-pages.mjs";
import { writeGeneratedFile } from "./write-generated-file.mjs";
import path from "node:path";
import { locales } from "./locale-config.mjs";

let isMain = false;
if (process.argv[1]) {
  try {
    isMain = realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    // Imports from stdin or eval may have no executable file to resolve.
  }
}
if (isMain && process.argv.length > 2) {
  throw new Error("Unknown argument; terminology polishing accepts no options and processes all translated locales");
}

const tradingApiPaths =
  /^(?:docs\.yml|docs\/pages\/(?:trading|getting-started|developer-api|sdk|solutions\/(?:matching-engine|operations-console))\/?)/;
const orderFocusedPaths =
  /^(?:docs\.yml|docs\/pages\/(?:trading\/(?:order-types|fees-and-slippage|take-profit-stop-loss)\.mdx|getting-started\/trading-workflow\.mdx|developer-api\/(?:rest-api(?:\/order)?|common-enums|websocket|websocket\/private-user-channel|integration-recommendations)\.mdx|sdk\/(?:trading-widget\/(?:overview|options-events)|agent-sdk\/(?:overview|php\/overview)|security\/webhooks-idempotency)\.mdx|solutions\/(?:matching-engine|operations-console)\.mdx))/;
const positionFocusedPaths =
  /^(?:docs\.yml|docs\/pages\/(?:trading|getting-started|developer-api\/(?:rest-api(?:\/position)?|common-enums|websocket|websocket\/private-user-channel|authentication)|sdk\/trading-widget|solutions\/(?:matching-engine|operations-console))\/?)/;
const agentSdkOverviewPath = /^docs\/pages\/sdk\/agent-sdk\/overview\.mdx$/;
const securityReportingPaths = /^(?:docs\.yml|docs\/pages\/(?:security\/bug-bounty-program|company\/security-reporting|resources\/support-request-template)\.mdx)$/;
const severeWebhookTerminologyPaths =
  /^(?:docs\.yml|docs\/pages\/(?:security-compliance\/security-architecture|sdk\/security\/(?:troubleshooting|secrets-signing)|sdk\/agent-sdk\/(?:overview|php\/quick-start|java\/quick-start))\.mdx)$/;
const localesWithJoinedUrlWords = new Set(["ja", "zh-CN", "zh-TW"]);
const joinedUrlWord = /URL\p{L}/u;

function shouldCheckUrlJoins(content, locale, relativePath) {
  return (relativePath === "docs.yml" || relativePath.endsWith(".mdx")) &&
    !localesWithJoinedUrlWords.has(locale) && content.includes("URL") && joinedUrlWord.test(content);
}

function splitProtectedMdx(content) {
  const protectedSyntax =
    /(```[\s\S]*?```|`[^`\n]*`|\]\([^)\n]*\)|(?:href|src)=["'][^"']*["']|https?:\/\/[^\s)"']+)/g;
  return content.split(protectedSyntax);
}

function mapOutsideProtectedMdx(content, transform) {
  const segments = splitProtectedMdx(content);
  for (let index = 0; index < segments.length; index += 2) segments[index] = transform(segments[index]);
  return segments.join("");
}

function findUnexpectedWordJoins(content, locale, relativePath) {
  if (localesWithJoinedUrlWords.has(locale) ||
      (relativePath !== "docs.yml" && !relativePath.endsWith(".mdx"))) return [];
  // Korean particles can attach to 6MM and ticker symbols. Allow uppercase
  // trading pairs such as USDCUSDT in every language.
  const checkNames = locale !== "ko" && /6MM\p{L}|USD[TC]\p{Ll}/u.test(content);
  if (!checkNames && !joinedUrlWord.test(content)) return [];
  const issues = new Set();
  const segments = splitProtectedMdx(content);
  for (let index = 0; index < segments.length; index += 2) {
    for (const [token, name] of segments[index].matchAll(/(URL|6MM|USD[TC](?=\p{Ll}))\p{L}+/gu)) {
      if (token === "URLs" || (!checkNames && name !== "URL")) continue;
      issues.add(`unexpected ${name} word join: ${token}`);
    }
  }
  return [...issues];
}

function polishUnexpectedUrlJoins(content, locale, relativePath) {
  if (!shouldCheckUrlJoins(content, locale, relativePath)) return content;
  return mapOutsideProtectedMdx(content, (segment) =>
    segment.replace(/URL\p{L}+/gu, (token) =>
      token === "URLs" ? token : `URL ${token.slice(3)}`,
    ),
  );
}

const qualityRulesByLocale = {
  it: [
    { pattern: /"Casa"/g, replacement: '"Pagina iniziale"', paths: /^docs\.yml$/ },
    {
      pattern: /Ragazz(?:i|ini) e Idempotenza/g,
      replacement: "Webhook e idempotenza",
      paths: severeWebhookTerminologyPaths,
    },
    { pattern: /Take Profitto/g, replacement: "Take Profit" },
    {
      pattern: /Moduli Motore e Core Abbinati/g,
      replacement: "Motore di matching e moduli core",
    },
    {
      pattern: /Sistema di scambio white-label/g,
      replacement: "Piattaforma di trading white-label",
    },
  ],
  de: [
    { pattern: /"Zuhause"/g, replacement: '"Startseite"', paths: /^docs\.yml$/ },
    { pattern: /Ordnungstypen/g, replacement: "Ordertypen", paths: orderFocusedPaths },
    { pattern: /Ordnungen/g, replacement: "Orders", paths: orderFocusedPaths },
    { pattern: /Ordnungs/g, replacement: "Order", paths: orderFocusedPaths },
    { pattern: /Ordnung/g, replacement: "Order", paths: orderFocusedPaths },
    { pattern: /Bestellungen/g, replacement: "Orders", paths: orderFocusedPaths },
    { pattern: /Bestellung/g, replacement: "Order", paths: orderFocusedPaths },
    { pattern: /Bestell(?=[A-Za-zÄÖÜäöüß])/g, replacement: "Order", paths: orderFocusedPaths },
    { pattern: /bestellungen/g, replacement: "Orders", paths: orderFocusedPaths },
    { pattern: /bestellung/g, replacement: "Order", paths: orderFocusedPaths },
    { pattern: /Veranstaltungen/g, replacement: "Ereignisse", paths: tradingApiPaths },
    { pattern: /Veranstaltung/g, replacement: "Ereignis", paths: tradingApiPaths },
    { pattern: /Randregeln/g, replacement: "Margin-Regeln" },
    {
      pattern: /Unterschrift der Anfrage/g,
      replacement: "Request-Signierung",
    },
    {
      pattern: /Abgleich von Engine und Kernmodulen/g,
      replacement: "Matching Engine und Kernmodule",
    },
    { pattern: /Ewige Kontrakte/g, replacement: "Perpetual Contracts" },
    { pattern: /ewige Kontrakte/g, replacement: "Perpetual Contracts" },
    {
      pattern: /Gewinn \/ Stop-Loss/g,
      replacement: "Take Profit / Stop Loss",
    },
  ],
  ru: [
    { pattern: /"Дом"/g, replacement: '"Главная"', paths: /^docs\.yml$/ },
    { pattern: /Порядками/g, replacement: "Ордерами", paths: orderFocusedPaths },
    { pattern: /порядками/g, replacement: "ордерами", paths: orderFocusedPaths },
    { pattern: /Порядков/g, replacement: "Ордеров", paths: orderFocusedPaths },
    { pattern: /порядков/g, replacement: "ордеров", paths: orderFocusedPaths },
    { pattern: /Порядки/g, replacement: "Ордера", paths: orderFocusedPaths },
    { pattern: /порядки/g, replacement: "ордера", paths: orderFocusedPaths },
    { pattern: /Порядка/g, replacement: "Ордера", paths: orderFocusedPaths },
    { pattern: /порядка/g, replacement: "ордера", paths: orderFocusedPaths },
    { pattern: /Порядку/g, replacement: "Ордеру", paths: orderFocusedPaths },
    { pattern: /порядку/g, replacement: "ордеру", paths: orderFocusedPaths },
    { pattern: /Порядке/g, replacement: "Ордере", paths: orderFocusedPaths },
    { pattern: /порядке/g, replacement: "ордере", paths: orderFocusedPaths },
    { pattern: /Порядок/g, replacement: "Ордер", paths: orderFocusedPaths },
    { pattern: /порядок/g, replacement: "ордер", paths: orderFocusedPaths },
    { pattern: /"Положение"/g, replacement: '"Позиция"', paths: /^docs\.yml$/ },
    { pattern: /Положения/g, replacement: "Позиции", paths: positionFocusedPaths },
    { pattern: /положения/g, replacement: "позиции", paths: positionFocusedPaths },
    { pattern: /Положений/g, replacement: "Позиций", paths: positionFocusedPaths },
    { pattern: /положений/g, replacement: "позиций", paths: positionFocusedPaths },
    { pattern: /Положение/g, replacement: "Позиция", paths: positionFocusedPaths },
    { pattern: /положение/g, replacement: "позиция", paths: positionFocusedPaths },
    { pattern: /Условия и позиции/g, replacement: "Условия и положения", paths: /^docs\.yml$/ },
    { pattern: /API звонки/g, replacement: "API-вызовы" },
    { pattern: /обратные звонки/g, replacement: "обратные вызовы" },
    { pattern: /Обратные звонки/g, replacement: "Обратные вызовы" },
    { pattern: /Позвоните/g, replacement: "Вызовите" },
    { pattern: /позвоните/g, replacement: "вызовите" },
    { pattern: /звонком/g, replacement: "вызовом" },
    { pattern: /звонок/g, replacement: "вызов" },
    { pattern: /Вечные контракты/g, replacement: "Бессрочные контракты" },
    { pattern: /вечные контракты/g, replacement: "бессрочные контракты" },
    { pattern: /Вечного счёта/g, replacement: "счёта бессрочных контрактов" },
    { pattern: /вечной торговли/g, replacement: "торговли бессрочными контрактами" },
    { pattern: /вечную торговлю/g, replacement: "торговлю бессрочными контрактами" },
    {
      pattern: /Механика рычага/g,
      replacement: "Механика кредитного плеча",
    },
    { pattern: /Правила маржины/g, replacement: "Правила маржи" },
    {
      pattern: /Система обмена с белой этикеткой/g,
      replacement: "White-label биржа",
    },
    { pattern: /белой этикеткой/g, replacement: "собственной маркой" },
    {
      pattern: /производных производов/g,
      replacement: "производных продуктов",
    },
  ],
  uk: [
    { pattern: /"Дім"/g, replacement: '"Головна"', paths: /^docs\.yml$/ },
    { pattern: /Порядок/g, replacement: "Ордер", paths: orderFocusedPaths },
    { pattern: /порядок/g, replacement: "ордер", paths: orderFocusedPaths },
    { pattern: /Положення/g, replacement: "Позиції", paths: positionFocusedPaths },
    { pattern: /положення/g, replacement: "позиції", paths: positionFocusedPaths },
    { pattern: /Умови та позиції/g, replacement: "Умови та положення", paths: /^docs\.yml$/ },
    {
      pattern: /Система обміну білими марками/g,
      replacement: "White-label біржа",
    },
    {
      pattern: /Механіка важеля/g,
      replacement: "Механіка кредитного плеча",
    },
  ],
  fr: [
    {
      pattern: /Programme de prime (?:sur les|d['’]?) insectes/g,
      replacement: "Programme de bug bounty",
    },
    {
      pattern: /Crochets et Idempotence/g,
      replacement: "Webhooks et idempotence",
      paths: severeWebhookTerminologyPaths,
    },
    { pattern: /\bPostes\b/g, replacement: "Positions", paths: positionFocusedPaths },
    { pattern: /\bpostes\b/g, replacement: "positions", paths: positionFocusedPaths },
    { pattern: /\bPoste\b/g, replacement: "Position", paths: positionFocusedPaths },
    { pattern: /\bposte\b/g, replacement: "position", paths: positionFocusedPaths },
    {
      pattern: /Modules de Moteur et Core Correspondants/g,
      replacement: "Moteur de matching et modules principaux",
    },
    { pattern: /Système de Commerce/g, replacement: "Système de trading" },
    { pattern: /frais et glissements/g, replacement: "frais et slippage" },
  ],
  "es-419": [
    {
      pattern: /Programa de (?:Recompensas?|Caza) por Insectos/g,
      replacement: "Programa de Recompensas por Vulnerabilidades",
    },
    {
      pattern: /Motor de Coincidencia y Módulos Básicos/g,
      replacement: "Motor de matching y módulos principales",
    },
    {
      pattern: /Sistema de Comercio API \/ SDK Embebido/g,
      replacement: "Sistema de trading con API / SDK embebidos",
    },
  ],
  "es-ES": [
    {
      pattern: /Programa de (?:Recompensas?|Caza) por Insectos/g,
      replacement: "Programa de Recompensas por Vulnerabilidades",
    },
    {
      pattern: /Emparejamiento de Motores y Módulos Básicos/g,
      replacement: "Motor de matching y módulos principales",
    },
    {
      pattern: /Sistema de Comercio API \/ SDK Embedded/g,
      replacement: "Sistema de trading con API / SDK integrados",
    },
  ],
  "pt-BR": [
    { pattern: /"Casa"/g, replacement: '"Início"', paths: /^docs\.yml$/ },
    {
      pattern: /Programa de (?:Recompensas?|Recompensa|Caça) por Insetos/g,
      replacement: "Programa de Recompensas por Vulnerabilidades",
    },
    {
      pattern: /Sistema de Troca de Marca Branca/g,
      replacement: "Plataforma de negociação white-label",
    },
    {
      pattern: /Motor Correspondente & Módulos Core/g,
      replacement: "Motor de matching e módulos principais",
    },
    { pattern: /Lucro \/ Stop Loss/g, replacement: "Take Profit / Stop Loss" },
  ],
  "pt-PT": [
    { pattern: /"Casa"/g, replacement: '"Início"', paths: /^docs\.yml$/ },
    {
      pattern: /Programa de (?:Recompensas?|Recompensa|Caça) por Insetos/g,
      replacement: "Programa de Recompensas por Vulnerabilidades",
    },
    {
      pattern: /Sistema de Troca de Marca Branca/g,
      replacement: "Plataforma de negociação white-label",
    },
    {
      pattern: /Motor Correspondente e Módulos Core/g,
      replacement: "Motor de matching e módulos principais",
    },
    {
      pattern: /Aceitar Lucro \/ Stop Loss/g,
      replacement: "Take Profit / Stop Loss",
    },
  ],
  id: [
    {
      pattern: /Sistem Pertukaran Label Putih/g,
      replacement: "Platform trading white-label",
    },
    { pattern: /Kontrak abadi/g, replacement: "Kontrak perpetual" },
    { pattern: /kontrak abadi/g, replacement: "kontrak perpetual" },
    {
      pattern: /Modul Mesin & Inti yang Cocok/g,
      replacement: "Mesin pencocokan dan modul inti",
    },
  ],
  pl: [
    { pattern: /"Dom"/g, replacement: '"Strona główna"', paths: /^docs\.yml$/ },
    {
      pattern: /Program nagród (?:za|na) robaki/g,
      replacement: "Program Bug Bounty",
    },
    {
      pattern: /Dowiedz sięWebSocket,\s*/g,
      replacement: "Dowiedz się, ",
      paths: /^docs\/pages\/developer-api\/overview\.mdx$/,
    },
    {
      pattern: /System wymiany białej etykiety/g,
      replacement: "Platforma transakcyjna white-label",
    },
    { pattern: /Kontrakty wieczyste/g, replacement: "Kontrakty perpetual" },
    { pattern: /kontrakty wieczyste/g, replacement: "kontrakty perpetual" },
    { pattern: /Typy zamówień/g, replacement: "Typy zleceń" },
    { pattern: /typy zamówień/g, replacement: "typy zleceń" },
    {
      pattern: /Podpisywanie wniosków/g,
      replacement: "Podpisywanie żądań",
    },
  ],
  vi: [
    { pattern: /Thứ tự/g, replacement: "Lệnh", paths: orderFocusedPaths },
    { pattern: /thứ tự/g, replacement: "lệnh", paths: orderFocusedPaths },
    {
      pattern: /Idmpotency/g,
      replacement: "Idempotency",
      paths: agentSdkOverviewPath,
    },
    {
      pattern: /Tính tương đồng/g,
      replacement: "Tính lũy đẳng",
    },
    {
      pattern: /tính tương đồng/g,
      replacement: "tính lũy đẳng",
    },
    {
      pattern: /Hệ thống Trao đổi nhãn trắng/g,
      replacement: "Nền tảng giao dịch white-label",
    },
    {
      pattern: /Trao đổi nhãn trắng/g,
      replacement: "Sàn giao dịch white-label",
    },
    {
      pattern: /trao đổi nhãn trắng/g,
      replacement: "sàn giao dịch white-label",
    },
    {
      pattern: /Hợp đồng vĩnh viễn/g,
      replacement: "Hợp đồng vĩnh cửu",
    },
    {
      pattern: /Hợp đồng Vĩnh viễn/g,
      replacement: "Hợp đồng Vĩnh cửu",
    },
    {
      pattern: /hợp đồng vĩnh viễn/g,
      replacement: "hợp đồng vĩnh cửu",
    },
  ],
  "zh-TW": [
    { pattern: /(?:昆蟲|蟲子)(?:懸賞|賞金)計畫/g, replacement: "漏洞懸賞計畫" },
    {
      pattern: /Webhook 與冪性/g,
      replacement: "Webhook 與冪等",
      paths: agentSdkOverviewPath,
    },
    { pattern: /勳章與職位/g, replacement: "訂單與倉位", paths: tradingApiPaths },
    { pattern: /秩序/g, replacement: "訂單", paths: orderFocusedPaths },
    { pattern: /職位/g, replacement: "倉位", paths: positionFocusedPaths },
    { pattern: /位置/g, replacement: "倉位", paths: positionFocusedPaths },
    { pattern: /永久合約/g, replacement: "永續合約" },
    { pattern: /白標交換/g, replacement: "白標交易所" },
    { pattern: /階冪性/g, replacement: "訂單冪等性" },
    { pattern: /冪性/g, replacement: "冪等性" },
    { pattern: /網鉤/g, replacement: "Webhook" },
    { pattern: /網路鉤/g, replacement: "Webhook" },
  ],
  ja: [
    { pattern: /階級と役職/g, replacement: "注文とポジション", paths: tradingApiPaths },
    { pattern: /秩序/g, replacement: "注文", paths: orderFocusedPaths },
    { pattern: /役職/g, replacement: "ポジション", paths: positionFocusedPaths },
    { pattern: /位置/g, replacement: "ポジション", paths: positionFocusedPaths },
    { pattern: /永久契約/g, replacement: "無期限契約" },
    { pattern: /ホワイトラベル交換/g, replacement: "ホワイトラベル取引所" },
    { pattern: /空席/g, replacement: "オープンポジション" },
    { pattern: /清算行動/g, replacement: "清算の仕組み" },
    { pattern: /冪性/g, replacement: "冪等性" },
  ],
  ko: [
    { pattern: /벌레 현상금 프로그램/g, replacement: "버그 바운티 프로그램", paths: securityReportingPaths },
    { pattern: /영구 계약/g, replacement: "무기한 계약" },
    { pattern: /계급 및 직책/g, replacement: "주문 및 포지션" },
    { pattern: /수업료 구조/g, replacement: "수수료 구조" },
    { pattern: /API Key 경영/g, replacement: "API Key 관리" },
    { pattern: /공석/g, replacement: "오픈 포지션" },
    { pattern: /등대성/g, replacement: "멱등성" },
    {
      pattern: /화이트라벨 교환 시스템/g,
      replacement: "화이트라벨 거래소 시스템",
    },
    { pattern: /건축 및 책임/g, replacement: "아키텍처 및 책임" },
  ],
  ar: [
    { pattern: /"المنزل"/g, replacement: '"الرئيسية"', paths: /^docs\.yml$/ },
    {
      pattern: /برنامج مكافآت الحشرات/g,
      replacement: "برنامج مكافآت اكتشاف الثغرات",
    },
    { pattern: /الترتيبات/g, replacement: "الأوامر", paths: orderFocusedPaths },
    { pattern: /الترتيب/g, replacement: "الأمر", paths: orderFocusedPaths },
    { pattern: /المواقع/g, replacement: "المراكز", paths: positionFocusedPaths },
    { pattern: /الموقع/g, replacement: "المركز", paths: positionFocusedPaths },
    {
      pattern: /Idemopency/g,
      replacement: "عدم تكرار المعالجة",
    },
    {
      pattern: /توقيع طلبات التوقيع/g,
      replacement: "توقيع الطلبات",
    },
    {
      pattern: /نظام التبادل الأبيض/g,
      replacement: "منصة تداول بعلامة بيضاء",
    },
  ],
  tr: [
    {
      pattern: /Beyaz etiketli değişim sistemi/g,
      replacement: "White-label borsa sistemi",
    },
    {
      pattern: /Sürekli Sözleşmeler/g,
      replacement: "Süresiz Vadeli İşlemler",
    },
    { pattern: /Sipariş [Tt]ür/g, replacement: "Emir tür" },
    { pattern: /sipariş tür/g, replacement: "emir tür" },
    {
      pattern: /Risk ve Tasfiye Etme/g,
      replacement: "Risk ve Likidasyon",
    },
  ],
  el: [
    {
      pattern: /Σύστημα ανταλλαγής λευκής ετικέτας/g,
      replacement: "Πλατφόρμα συναλλαγών white-label",
    },
    {
      pattern: /Σύστημα Ανταλλαγής Λευκής Ετικέτας/g,
      replacement: "Πλατφόρμα Συναλλαγών White-label",
    },
    {
      pattern: /Τύποι Παραγγελιών/g,
      replacement: "Τύποι Εντολών",
    },
    {
      pattern: /τύποι παραγγελιών/g,
      replacement: "τύποι εντολών",
    },
    {
      pattern: /Αίτημα υπογραφής/g,
      replacement: "Υπογραφή αιτήματος",
    },
  ],
};

const coreSeoOverrides = {
  ja: {
    home: "デジタル資産取引ソリューション、Developer API、Trading Widget SDK、Agent SDK、セキュリティ、コンプライアンス、パートナーサポートに関する6MM公式ドキュメントをご覧ください。",
    agentHeadline: "Java バックエンド統合向け 6MM Agent SDK",
    agentDescription: "6MM Agent SDK を使用して、Java バックエンドからの署名付き API 呼び出し、ユーザー紐付け、資産振替、取引入口 URL の生成、冪等処理、Webhook 検証を実装します。",
  },
  ru: {
    home: "Официальная документация 6MM по решениям для торговли цифровыми активами, Developer API, Trading Widget SDK, Agent SDK, безопасности, комплаенсу и поддержке партнёров.",
    agentHeadline: "6MM Agent SDK для интеграции Java-бэкендов",
    agentDescription: "Используйте 6MM Agent SDK для подписанных API-вызовов из Java-бэкендов, привязки пользователей, переводов активов, создания URL входа в торговлю, идемпотентной обработки и проверки вебхуков.",
  },
  "es-419": {
    home: "Consulta la documentación oficial de 6MM sobre soluciones de trading de activos digitales, Developer API, Trading Widget SDK, Agent SDK, seguridad, cumplimiento y soporte para socios.",
    agentHeadline: "6MM Agent SDK para integrar backends en Java",
    agentDescription: "Usa 6MM Agent SDK para realizar llamadas API firmadas desde backends en Java, vincular usuarios, transferir activos, generar URL de acceso al trading, garantizar la idempotencia y verificar webhooks.",
  },
  it: {
    home: "Consulta la documentazione ufficiale 6MM su soluzioni di trading di asset digitali, Developer API, Trading Widget SDK, Agent SDK, sicurezza, conformità e supporto ai partner.",
    agentHeadline: "6MM Agent SDK per l’integrazione backend in Java",
    agentDescription: "Usa 6MM Agent SDK per effettuare chiamate API firmate da backend Java, associare gli utenti, trasferire asset, generare URL di accesso al trading, gestire l’idempotenza e verificare i webhook.",
  },
  fr: {
    home: "Consultez la documentation officielle 6MM sur les solutions de trading d’actifs numériques, la Developer API, le Trading Widget SDK, l’Agent SDK, la sécurité, la conformité et le support partenaire.",
    agentHeadline: "6MM Agent SDK pour l’intégration de backends Java",
    agentDescription: "Utilisez 6MM Agent SDK pour effectuer des appels API signés depuis des backends Java, associer les utilisateurs, transférer des actifs, générer des URL d’accès au trading, assurer l’idempotence et vérifier les webhooks.",
  },
  de: {
    home: "Entdecken Sie die offizielle 6MM-Dokumentation zu Digital-Asset-Handelslösungen, Developer API, Trading Widget SDK, Agent SDK, Sicherheit, Compliance und Partner-Support.",
    agentHeadline: "6MM Agent SDK für die Integration von Java-Backends",
    agentDescription: "Nutzen Sie das 6MM Agent SDK für signierte API-Aufrufe aus Java-Backends, Benutzerverknüpfung, Asset-Transfers, Trading-Einstiegs-URLs, idempotente Verarbeitung und Webhook-Verifizierung.",
  },
  "zh-TW": {
    home: "查看 6MM 官方文件，涵蓋數位資產交易解決方案、Developer API、Trading Widget SDK、Agent SDK、安全、合規與合作夥伴支援。",
    agentHeadline: "適用於 Java 後端整合的 6MM Agent SDK",
    agentDescription: "使用 6MM Agent SDK 在 Java 後端完成已簽章的 API 呼叫、使用者綁定、資產劃轉、交易入口 URL 建立、冪等處理及 Webhook 驗證。",
  },
  "pt-BR": {
    home: "Consulte a documentação oficial da 6MM sobre soluções de negociação de ativos digitais, Developer API, Trading Widget SDK, Agent SDK, segurança, conformidade e suporte a parceiros.",
    agentHeadline: "6MM Agent SDK para integração de backends Java",
    agentDescription: "Use o 6MM Agent SDK para fazer chamadas de API assinadas em backends Java, vincular usuários, transferir ativos, gerar URLs de acesso à negociação, garantir idempotência e verificar webhooks.",
  },
  id: {
    home: "Jelajahi dokumentasi resmi 6MM tentang solusi perdagangan aset digital, Developer API, Trading Widget SDK, Agent SDK, keamanan, kepatuhan, dan dukungan mitra.",
    agentHeadline: "6MM Agent SDK untuk integrasi backend Java",
    agentDescription: "Gunakan 6MM Agent SDK untuk panggilan API yang ditandatangani dari backend Java, pengikatan pengguna, transfer aset, pembuatan URL akses trading, pemrosesan idempoten, dan verifikasi webhook.",
  },
  pl: {
    home: "Poznaj oficjalną dokumentację 6MM dotyczącą rozwiązań do handlu aktywami cyfrowymi, Developer API, Trading Widget SDK, Agent SDK, bezpieczeństwa, zgodności i wsparcia partnerów.",
    agentHeadline: "6MM Agent SDK do integracji backendów Java",
    agentDescription: "Użyj 6MM Agent SDK do podpisanych wywołań API z backendów Java, powiązywania użytkowników, transferów aktywów, generowania adresów URL wejścia do handlu, obsługi idempotencji i weryfikacji webhooków.",
  },
  vi: {
    home: "Khám phá tài liệu chính thức của 6MM về giải pháp giao dịch tài sản số, Developer API, Trading Widget SDK, Agent SDK, bảo mật, tuân thủ và hỗ trợ đối tác.",
    agentHeadline: "6MM Agent SDK cho tích hợp backend Java",
    agentDescription: "Sử dụng 6MM Agent SDK để thực hiện lệnh gọi API có chữ ký từ backend Java, liên kết người dùng, chuyển tài sản, tạo URL truy cập giao dịch, bảo đảm tính lũy đẳng và xác minh webhook.",
  },
  uk: {
    home: "Офіційна документація 6MM щодо рішень для торгівлі цифровими активами, Developer API, Trading Widget SDK, Agent SDK, безпеки, комплаєнсу та підтримки партнерів.",
    agentHeadline: "6MM Agent SDK для інтеграції Java-бекендів",
    agentDescription: "Використовуйте 6MM Agent SDK для підписаних API-викликів із Java-бекендів, прив’язування користувачів, переказів активів, створення URL входу в торгівлю, ідемпотентної обробки та перевірки вебхуків.",
  },
  "pt-PT": {
    home: "Consulte a documentação oficial da 6MM sobre soluções de negociação de ativos digitais, Developer API, Trading Widget SDK, Agent SDK, segurança, conformidade e apoio a parceiros.",
    agentHeadline: "6MM Agent SDK para integração de backends Java",
    agentDescription: "Utilize o 6MM Agent SDK para chamadas API assinadas em backends Java, associar utilizadores, transferir ativos, gerar URLs de acesso à negociação, garantir a idempotência e verificar webhooks.",
  },
  "es-ES": {
    home: "Consulta la documentación oficial de 6MM sobre soluciones de trading de activos digitales, Developer API, Trading Widget SDK, Agent SDK, seguridad, cumplimiento normativo y soporte a socios.",
    agentHeadline: "6MM Agent SDK para integrar backends en Java",
    agentDescription: "Utiliza 6MM Agent SDK para realizar llamadas API firmadas desde backends en Java, vincular usuarios, transferir activos, generar URL de acceso al trading, garantizar la idempotencia y verificar webhooks.",
  },
  ar: {
    home: "اطّلع على وثائق 6MM الرسمية لحلول تداول الأصول الرقمية وDeveloper API وTrading Widget SDK وAgent SDK والأمان والامتثال ودعم الشركاء.",
    agentHeadline: "6MM Agent SDK لتكامل خدمات Java الخلفية",
    agentDescription: "استخدم 6MM Agent SDK لتنفيذ استدعاءات API موقّعة من خدمات Java الخلفية، وربط المستخدمين، وتحويل الأصول، وإنشاء روابط الدخول إلى التداول، وضمان عدم تكرار المعالجة، والتحقق من Webhook.",
  },
};

const coreFieldOverridesByLocale = {
  ja: {
    "docs/pages/sdk/trading-widget/overview.mdx": {
      description:
        "6MM のデジタル資産取引ターミナルをパートナーサイトに組み込み、安全な認証、表示制御、ランタイムメソッド、ライフサイクルイベントを利用する方法を説明します。",
    },
    "docs/pages/resources/overview.mdx": {
      description:
        "テンプレート、本番チェックリスト、ブランド素材、運用引き継ぎガイド、連絡先、パートナーサポートを含む、6MM の統合・ローンチ資料をご確認ください。",
    },
  },
  "es-419": {
    "docs/pages/developer-api/overview.mdx": {
      description:
        "Aprende a integrar 6MM Developer API, incluida la autenticación, la firma de solicitudes, los endpoints REST, los flujos WebSocket, la gestión de errores y las recomendaciones para producción.",
    },
  },
  it: {
    "docs/pages/home.mdx": {
      title: "6MM Documentazione sull’infrastruttura di trading",
    },
  },
  fr: {
    "docs/pages/security-compliance/overview.mdx": {
      headline:
        "Sécurité et conformité de 6MM pour les intégrations de trading",
    },
    "docs/pages/resources/overview.mdx": {
      description:
        "Découvrez les ressources d’intégration et de lancement de 6MM, notamment les modèles, les listes de contrôle de production, les ressources de marque, les guides de transfert opérationnel, les contacts et le support partenaire.",
    },
  },
  de: {
    "docs/pages/developer-api/overview.mdx": {
      description:
        "Erfahren Sie, wie Sie die 6MM Developer API integrieren, einschließlich Authentifizierung, Request Signing, REST-Endpunkten, WebSocket-Streams, Fehlerbehandlung und Hinweisen für den Produktivbetrieb.",
    },
  },
  "zh-TW": {
    "docs/pages/resources/overview.mdx": {
      description:
        "查看 6MM 整合與上線資源，包括範本、正式上線檢查表、品牌素材、營運交接指南、聯絡資訊與合作夥伴支援。",
    },
  },
  "pt-BR": {
    "docs/pages/resources/overview.mdx": {
      description:
        "Encontre recursos de integração e lançamento da 6MM, incluindo modelos, checklists de produção, ativos de marca, orientações para a transição operacional, contatos e suporte a parceiros.",
    },
  },
  id: {
    "docs/pages/resources/overview.mdx": {
      headline:
        "Dokumentasi Sumber Daya Integrasi dan Dukungan Mitra 6MM",
    },
  },
  pl: {
    "docs/pages/developer-api/overview.mdx": {
      description:
        "Dowiedz się, jak zintegrować się z 6MM Developer API, w tym z uwierzytelnianiem, podpisywaniem żądań, punktami końcowymi REST, strumieniami WebSocket, obsługą błędów i wytycznymi dotyczącymi środowiska produkcyjnego.",
    },
  },
  vi: {
    "docs/pages/sdk/trading-widget/overview.mdx": {
      description:
        "Tìm hiểu cách nhúng thiết bị đầu cuối giao dịch tài sản số 6MM vào trang web của đối tác với cơ chế xác thực an toàn, điều khiển hiển thị, phương thức runtime và sự kiện vòng đời.",
    },
  },
  uk: {
    "docs/pages/developer-api/overview.mdx": {
      description:
        "Дізнайтеся, як інтегрувати 6MM Developer API, зокрема автентифікацію, підписання запитів, кінцеві точки REST, потоки WebSocket, обробку помилок і рекомендації щодо робочого середовища.",
    },
    "docs/pages/resources/overview.mdx": {
      description:
        "Знайдіть ресурси 6MM для інтеграції та запуску, зокрема шаблони, контрольні списки для робочого середовища, бренд-матеріали, настанови з операційної передачі, контакти й підтримку партнерів.",
    },
  },
  "pt-PT": {
    "docs/pages/home.mdx": {
      title: "6MM Documentação da Infraestrutura de Negociação",
    },
    "docs/pages/developer-api/overview.mdx": {
      headline:
        "Documentação da 6MM Developer API para plataformas de negociação",
    },
  },
  ar: {
    "docs/pages/sdk/trading-widget/overview.mdx": {
      headline: "وثائق تكامل 6MM Trading Widget SDK",
    },
  },
};

const coreTextReplacementsByLocale = {
  ja: {
    "docs/pages/home.mdx": [
      [
        "認証、リクエスト署名、エンドポイントの REST 、 WebSocket ストリーム、本番エラー処理を統合します。",
        "認証、リクエスト署名、REST エンドポイント、WebSocket ストリーム、本番環境のエラー処理を統合します。",
      ],
    ],
  },
  ru: {
    "docs/pages/home.mdx": [
      [
        "Интегрируйте аутентификацию, подписывание запросов, REST конечных точек, WebSocket потоков и обработку ошибок в производстве.",
        "Интегрируйте аутентификацию, подписание запросов, конечные точки REST, потоки WebSocket и обработку ошибок в рабочей среде.",
      ],
      [
        "Внедрить 6MM интерфейс для торговли цифровыми активами в партнёрский веб-продукт.",
        "Внедрите интерфейс 6MM для торговли цифровыми активами в партнёрский веб-продукт.",
      ],
    ],
  },
  "es-419": {
    "docs/pages/home.mdx": [
      [
        "Integra autenticación, firma de solicitudes, REST endpoints, WebSocket flujos y manejo de errores de producción.",
        "Integra la autenticación, la firma de solicitudes, los endpoints REST, los flujos WebSocket y la gestión de errores en producción.",
      ],
      [
        "Integra la 6MM interfaz de trading de activos digitales dentro de un producto web de un socio.",
        "Integra la interfaz de trading de activos digitales de 6MM en el producto web de un socio.",
      ],
    ],
  },
  it: {
    "docs/pages/home.mdx": [
      [
        "Incorpora l'interfaccia di trading di 6MM asset digitali all'interno di un prodotto web partner.",
        "Incorpora l’interfaccia 6MM per il trading di asset digitali in un prodotto web del partner.",
      ],
      [
        "Rivedere i controlli di sicurezza, la preparazione alla conformità e le responsabilità di produzione.",
        "Rivedi i controlli di sicurezza, la preparazione alla conformità e le responsabilità in produzione.",
      ],
    ],
  },
  fr: {
    "docs/pages/home.mdx": [
      [
        "Intégrez l’authentification, la signature de requêtes, les terminaux REST , les flux WebSocket et la gestion des erreurs de production.",
        "Intégrez l’authentification, la signature des requêtes, les points de terminaison REST, les flux WebSocket et la gestion des erreurs en production.",
      ],
    ],
  },
  de: {
    "docs/pages/home.mdx": [
      [
        "Integrieren Sie die 6MM digitale Vermögenshandelsoberfläche in ein Partner-Webprodukt.",
        "Integrieren Sie die digitale Asset-Handelsoberfläche von 6MM in ein Partner-Webprodukt.",
      ],
    ],
    "docs/pages/sdk/trading-widget/overview.mdx": [
      [
        "Der öffentliche Integrationspfad bleibt unter dem v1-Skript URL stabil.",
        "Die öffentliche Integrations-URL bleibt unter dem v1-Skriptpfad stabil.",
      ],
    ],
  },
  "zh-TW": {
    "docs/pages/home.mdx": [
      [
        "整合認證、請求簽署、 REST 端點、 WebSocket 串流及生產錯誤處理。",
        "整合認證、請求簽署、REST 端點、WebSocket 串流與正式環境錯誤處理。",
      ],
      [
        "從後端處理簽名、使用者綁定、傳輸和 webhook 驗證。",
        "從後端處理簽章、使用者綁定、資產劃轉與 Webhook 驗證。",
      ],
    ],
  },
  "pt-BR": {
    "docs/pages/home.mdx": [
      [
        "Integre autenticação, assinatura de requisições, endpoints REST , fluxos de WebSocket e manejo de erros de produção.",
        "Integre autenticação, assinatura de requisições, endpoints REST, fluxos WebSocket e tratamento de erros em produção.",
      ],
      [
        "Incorpore a 6MM interface de negociação de ativos digitais dentro do produto web de um parceiro.",
        "Incorpore a interface de negociação de ativos digitais da 6MM ao produto web de um parceiro.",
      ],
    ],
  },
  id: {
    "docs/pages/home.mdx": [
      [
        "Tinjau kontrol keamanan, persiapan kepatuhan, dan tanggung jawab produksi.",
        "Tinjau kontrol keamanan, kesiapan kepatuhan, dan tanggung jawab operasional di lingkungan produksi.",
      ],
    ],
  },
  pl: {
    "docs/pages/home.mdx": [
      [
        "Umieść 6MM interfejs handlu aktywami cyfrowymi w partnerskim produkcie internetowym.",
        "Umieść interfejs 6MM do handlu aktywami cyfrowymi w partnerskim produkcie internetowym.",
      ],
      [
        "Przegląd kontroli bezpieczeństwa, przygotowania do zgodności oraz obowiązków produkcyjnych.",
        "Przejrzyj mechanizmy kontroli bezpieczeństwa, przygotowanie do zgodności oraz obowiązki w środowisku produkcyjnym.",
      ],
    ],
    "docs/pages/sdk/agent-sdk/overview.mdx": [
      [
        "Partner endpoint for 6MM webhook notifications.",
        "Punkt końcowy partnera do odbierania powiadomień webhook od 6MM.",
      ],
    ],
  },
  vi: {
    "docs/pages/home.mdx": [
      [
        "Tích hợp xác thực, ký yêu cầu, điểm cuối REST , luồng WebSocket và xử lý lỗi sản xuất.",
        "Tích hợp xác thực, ký yêu cầu, endpoint REST, luồng WebSocket và xử lý lỗi trong môi trường production.",
      ],
      [
        "Xử lý việc ký, liên kết người dùng, chuyển giao và xác minh webhook từ backend của bạn.",
        "Xử lý việc ký, liên kết người dùng, chuyển tài sản và xác minh Webhook từ backend.",
      ],
    ],
    "docs/pages/sdk/agent-sdk/overview.mdx": [
      [
        'title="Webhooks & Idempotency"',
        'title="Webhook và tính lũy đẳng"',
      ],
    ],
  },
  uk: {
    "docs/pages/home.mdx": [
      [
        "Підготувати матеріали для запуску, брендові активи, оперативну передачу, запити на підтримку та ділові контакти.",
        "Підготуйте матеріали для запуску, бренд-матеріали, операційну передачу, запити до служби підтримки та ділові контакти.",
      ],
    ],
  },
  "pt-PT": {
    "docs/pages/home.mdx": [
      [
        "Incorpore a 6MM interface de negociação de ativos digitais dentro de um produto web parceiro.",
        "Incorpore a interface de negociação de ativos digitais da 6MM num produto web do parceiro.",
      ],
    ],
  },
  "es-ES": {
    "docs/pages/home.mdx": [
      [
        "Integra autenticación, firma de solicitudes, REST endpoints, WebSocket flujos y gestión de errores de producción.",
        "Integra la autenticación, la firma de solicitudes, los endpoints REST, los flujos WebSocket y la gestión de errores en producción.",
      ],
      [
        "Integra la 6MM interfaz de trading de activos digitales dentro de un producto web de socios.",
        "Integra la interfaz de trading de activos digitales de 6MM en el producto web de un socio.",
      ],
      [
        "Preparar los materiales de lanzamiento, los activos de marca, la transferencia operativa, solicitudes de soporte y contactos empresariales.",
        "Prepara los materiales de lanzamiento, los activos de marca, el traspaso operativo, las solicitudes de soporte y los contactos empresariales.",
      ],
    ],
  },
  ar: {
    "docs/pages/home.mdx": [
      [
        "دمج المصادقة، توقيع الطلبات، نقاط REST النهائية، تدفقات WebSocket ، والتعامل مع أخطاء الإنتاج.",
        "ادمج المصادقة وتوقيع الطلبات ونقاط نهاية REST وتدفّقات WebSocket ومعالجة أخطاء بيئة الإنتاج.",
      ],
      [
        "تعامل مع التوقيع، وربط المستخدم، والنقلات، والتحقق من webhook من الخلفية.",
        "أدِر التوقيع وربط المستخدم وتحويل الأصول والتحقق من Webhook من نظامك الخلفي.",
      ],
    ],
    "docs/pages/sdk/agent-sdk/overview.mdx": [
      [
        "يخزن الواجهة الخلفية معرف الأعمال المرتجع وتعالج webhooks لاحقا بشكل متكامل.",
        "يخزّن النظام الخلفي معرّف العملية المُعاد، ثم يعالج إشعارات Webhook اللاحقة بصورة تضمن عدم تكرار المعالجة.",
      ],
    ],
  },
};

const approvedAgentOverviewIntroByLocale = {
  ru: "Используйте Agent SDK, когда вашему бэкенду необходимо связать пользователя партнёра, перемещать активы в рамках утверждённого рабочего процесса, запрашивать торговые записи, создавать URL для входа во встроенную торговлю или проверять уведомления Webhook. Используйте [Trading Widget SDK](/ru/sdk/trading-widget/overview) отдельно, когда партнёрский фронтенд должен отображать торговый интерфейс.",
  "es-419":
    "Usa el Agent SDK cuando tu backend necesite vincular a un usuario socio, mover activos mediante un flujo aprobado, consultar registros de trading, crear una URL de acceso al trading embebido o verificar notificaciones de Webhook. Usa el [Trading Widget SDK](/es-419/sdk/trading-widget/overview) por separado cuando el frontend del socio necesite mostrar la interfaz de trading.",
  it: "Usa l’Agent SDK quando il backend deve associare un utente partner, trasferire asset tramite un flusso approvato, consultare i registri di trading, creare un URL di accesso al trading integrato o verificare le notifiche Webhook. Usa separatamente il [Trading Widget SDK](/it/sdk/trading-widget/overview) quando il frontend del partner deve mostrare l’interfaccia di trading.",
  fr: "Utilisez l’Agent SDK lorsque votre backend doit associer un utilisateur partenaire, transférer des actifs via un workflow approuvé, consulter les historiques de trading, créer une URL d’accès au trading intégré ou vérifier les notifications Webhook. Utilisez le [Trading Widget SDK](/fr/sdk/trading-widget/overview) séparément lorsque le frontend partenaire doit afficher l’interface de trading.",
  de: "Verwenden Sie das Agent SDK, wenn Ihr Backend einen Partnerbenutzer verknüpfen, Assets über einen genehmigten Workflow übertragen, Handelsdaten abfragen, eine Einstiegs-URL für den eingebetteten Handel erstellen oder Webhook-Benachrichtigungen prüfen muss. Verwenden Sie das [Trading Widget SDK](/de/sdk/trading-widget/overview) separat, wenn das Partner-Frontend die Handelsoberfläche anzeigen soll.",
  "pt-BR":
    "Use o Agent SDK quando o backend precisar vincular um usuário parceiro, transferir ativos por um fluxo aprovado, consultar registros de negociação, criar uma URL de acesso à negociação incorporada ou verificar notificações de webhook. Use o [Trading Widget SDK](/pt-BR/sdk/trading-widget/overview) separadamente quando o frontend do parceiro precisar exibir a interface de negociação.",
  id: "Gunakan Agent SDK saat backend Anda perlu menghubungkan pengguna mitra, memindahkan aset melalui alur kerja yang disetujui, membaca catatan perdagangan, membuat URL akses embedded trading, atau memverifikasi notifikasi webhook. Gunakan [Trading Widget SDK](/id/sdk/trading-widget/overview) secara terpisah saat frontend mitra perlu menampilkan antarmuka trading.",
  pl: "Użyj Agent SDK, gdy backend musi powiązać użytkownika partnera, przenosić aktywa w zatwierdzonym procesie, pobierać dane transakcyjne, utworzyć adres URL wejścia do handlu osadzonego lub zweryfikować powiadomienia webhook. Użyj [Trading Widget SDK](/pl/sdk/trading-widget/overview) osobno, gdy frontend partnera ma wyświetlać interfejs handlowy.",
  vi: "Sử dụng Agent SDK khi backend cần liên kết người dùng đối tác, chuyển tài sản qua quy trình đã được phê duyệt, truy vấn lịch sử giao dịch, tạo URL truy cập giao dịch nhúng hoặc xác minh thông báo Webhook. Sử dụng [Trading Widget SDK](/vi/sdk/trading-widget/overview) riêng khi frontend đối tác cần hiển thị giao diện giao dịch.",
  uk: "Використовуйте Agent SDK, коли бекенду потрібно пов’язати користувача партнера, перемістити активи за затвердженим робочим процесом, отримати торгові записи, створити URL для входу у вбудовану торгівлю або перевірити сповіщення Webhook. Використовуйте [Trading Widget SDK](/uk/sdk/trading-widget/overview) окремо, коли партнерський фронтенд має відображати торговий інтерфейс.",
  "pt-PT":
    "Utilize o Agent SDK quando o backend precisar de associar um utilizador parceiro, transferir ativos através de um fluxo aprovado, consultar registos de negociação, criar um URL de acesso à negociação incorporada ou verificar notificações de webhook. Utilize o [Trading Widget SDK](/pt-PT/sdk/trading-widget/overview) separadamente quando o frontend do parceiro tiver de apresentar a interface de negociação.",
  "es-ES":
    "Utiliza el Agent SDK cuando tu backend necesite vincular a un usuario socio, transferir activos mediante un flujo aprobado, consultar registros de trading, crear una URL de acceso al trading integrado o verificar notificaciones de Webhook. Utiliza el [Trading Widget SDK](/es-ES/sdk/trading-widget/overview) por separado cuando el frontend del socio necesite mostrar la interfaz de trading.",
  ar: "استخدم Agent SDK عندما يحتاج نظامك الخلفي إلى ربط مستخدم تابع للشريك، أو نقل الأصول عبر سير عمل معتمد، أو الاستعلام عن سجلات التداول، أو إنشاء عنوان URL للدخول إلى التداول المضمّن، أو التحقق من إشعارات Webhook. استخدم [Trading Widget SDK](/ar/sdk/trading-widget/overview) بشكل منفصل عندما تحتاج الواجهة الأمامية للشريك إلى عرض واجهة التداول.",
};

// Polishing and validation share the exact field text and rule order.
// Apply general SEO copy before page-specific overrides for the same file.
const approvedMetadata = Object.create(null);
function addMetadata(locale, file, fields, group = "core") {
  const pages = approvedMetadata[locale] ??= Object.create(null);
  const rules = pages[file] ??= [];
  for (const [field, value] of Object.entries(fields)) {
    const line = `${field}: ${JSON.stringify(value)}`;
    const missing = group === "home"
      ? "approved home description is missing"
      : `approved ${group} metadata is missing: ${line}`;
    rules.push({ pattern: new RegExp(`^${field}:.*$`, "m"), line, missing });
  }
}
for (const [locale, core] of Object.entries(coreSeoOverrides)) {
  addMetadata(locale, "docs/pages/home.mdx", { description: core.home }, "home");
  addMetadata(locale, "docs/pages/sdk/agent-sdk/overview.mdx", {
    title: "6MM Agent SDK", headline: core.agentHeadline, description: core.agentDescription,
  }, "Agent SDK");
}
for (const [locale, pages] of Object.entries(coreFieldOverridesByLocale)) {
  for (const [file, fields] of Object.entries(pages)) addMetadata(locale, file, fields);
}

function setUniqueLineContaining(content, marker, value) {
  const match = content.indexOf(marker);
  if (match === -1) return content;
  const end = content.indexOf("\n", match);
  // Multiple mentions on one line are fine, but a second line is ambiguous.
  if (end !== -1 && content.includes(marker, end + 1)) return content;
  const start = content.lastIndexOf("\n", match) + 1;
  return content.slice(0, start) + value + (end === -1 ? "" : content.slice(end));
}

function replacePhrases(content, entries) {
  if (!entries) return content;
  for (const [from, to] of entries) {
    // Keep each replacement literal, including dollar signs, and in glossary order.
    if (content.includes(from)) content = content.replaceAll(from, () => to);
  }
  return content;
}

function applyApprovedCoreCopy(content, locale, relativePath) {
  let output = content;
  approvedMetadata[locale]?.[relativePath]?.forEach(({ pattern, line }) => {
    output = pattern.test(output)
      ? output.replace(pattern, line)
      : output.replace(/^title:.*$/m, title => `${title}\n${line}`);
  });
  output = replacePhrases(output, coreTextReplacementsByLocale[locale]?.[relativePath]);
  const agentIntro = approvedAgentOverviewIntroByLocale[locale];
  if (agentIntro && agentSdkOverviewPath.test(relativePath)) {
    output = setUniqueLineContaining(
      output,
      "[Trading Widget SDK](",
      agentIntro,
    );
  }
  return output;
}

const predictionGlossaryEntries = Object.fromEntries(
  Object.entries({
    ja: {
      "精度と沈み込み": "精度と決済", "細胞成分": "セルの構成", "返品": "払戻金",
      "永久アカウント": "無期限契約アカウント", "永久取引": "無期限契約取引",
      "勝ちグリッドの順序": "予測グリッドの勝ち注文", "カスタムオーダーを獲得": "カスタム予測の勝ち注文",
      "支払いなしで注文を失った場合": "負け注文（払戻額なし）", "実際に動作した例": "計算例",
      "予選ヒットなし": "有効なタッチなし", "料金は窓口中は横切らずに外に留まります": "有効時間内に価格が区間外にとどまり、区間を横切らない",
      "100 件の勝利注文 USDT": "賭け金 100 USDT の勝ち注文",
    },
    ru: { "Пользовательская сеть PnL": "Чистый результат пользователя", "Ничья и расчет": "Определение результата и расчёт" },
    fr: { "Les chances sont un multiplicateur de rendement": "Les cotes sont un multiplicateur de paiement", "les guillemets au-dessus du maximum": "les cotes supérieures au maximum" },
    de: { "Eine qualifizierende Note reicht aus": "Eine gültige Preisberührung reicht aus" },
    ar: {
      "دفعات التنبؤ والخسارة والخسارة": "مدفوعات التنبؤ والأرباح والخسائر",
      "دفعات التنبؤ والخسارة والخسائر": "مدفوعات التنبؤ والأرباح والخسائر",
      "آليات احتمالات التنبؤ": "آليات مضاعفات العائد في التنبؤ",
      "الاحتمالات هي مضاعف العائد": "نسبة العائد هي مضاعف المبلغ المدفوع",
      "احتمالات ثابتة": "مضاعفات عائد ثابتة", "الاحتمالات الثابتة": "مضاعفات العائد الثابتة",
      "حمام السباحة": "مجمع السيولة", "المسبحين": "مجمعي السيولة",
      "علامات الاقتباس": "عروض الأسعار", "اقتباس ديناميكي": "عرض أسعار متغير",
      "الحصة الصحيحة": "مبلغ الرهان المؤهل للاحتساب",
      "الفوز بترتيب الشبكة": "أمر شبكة رابح", "فقدان النظام مع عدم وجود دفع تعويضات": "أمر خاسر دون عائد",
      "الفراغات": "الأوامر الملغاة", "الصعاب والخلايا غير المتاحة": "مضاعفات العائد والخلايا غير المتاحة",
    },

    ko: {
      "확률 메커니즘": "배당률 체계", "확률은 수익 승수입니다": "배당률은 지급 배수입니다",
      "고정 확률": "고정 배당률", "따옴표": "배당률", "목표 반품": "목표 환급률",
      "승률 경계": "배당률 한도", "말뚝": "베팅 금액", "시장평균가": "마크 가격",
      "구성에서는 Up 견적을 1에 목표 수익률 계수를 Down 풀에 곱하고 Up 풀에 제안된 스테이크로 나눈 값으로 설명합니다. Down의 경우 두 개의 풀을 교환합니다. 구성된 하한 및 상한은 결과를 제한합니다.": "상승(Up) 배당률은 1 + 목표 환급 계수 × 하락 풀 ÷ (상승 풀 + 신규 베팅 금액)으로 계산합니다. 하락(Down)은 두 풀을 서로 바꿉니다. 계산 결과에는 설정된 최솟값과 최댓값이 적용됩니다.",
    },
  }).map(([locale, glossary]) => [locale, Object.entries(glossary)]),
);

function polishPredictionCopy(content, locale, relativePath) {
  if (!relativePath.startsWith("docs/pages/prediction/")) return content;
  const output = content.replace(/^(#{1,6})(?=[^#\s])/gm, "$1 ")
    .replace(/^(\d+\.)(?=\S)/gm, "$1 ");
  const entries = predictionGlossaryEntries[locale];
  if (!entries?.length) return output;
  return mapOutsideProtectedMdx(output, text => replacePhrases(text, entries));
}

// Navigation generation passes a raw label. The offline polisher sees a
// quoted YAML section or the corresponding resource card title.
const launchMaterials = {
  ja: ["打ち上げ材料", "本番公開資料"],
  "zh-TW": ["發射材料", "上線資料"],
  vi: ["Vật liệu phóng", "Tài liệu ra mắt"],
  tr: ["Fırlatma Malzemeleri", "Canlıya Geçiş Belgeleri"],
  ko: ["발사 재료", "출시 자료"],
  el: ["Υλικά εκτόξευσης", "Υλικό για την έναρξη λειτουργίας"],
};

function polishLaunchMaterials(content, locale, relativePath) {
  const labels = launchMaterials[locale];
  if (!labels) return content;
  const [previous, reviewed] = labels;
  if (relativePath === "docs.yml") {
    if (content === previous) return reviewed;
    return content.replace('- section: "' + previous + '"', '- section: "' + reviewed + '"');
  }
  if (relativePath === "docs/pages/resources/overview.mdx") {
    return content.replace('<Card title="' + previous + '"', '<Card title="' + reviewed + '"');
  }
  return content;
}

export function polishMachineTranslation(content, locale, relativePath) {
  let output = polishUnexpectedUrlJoins(content, locale, relativePath);
  for (const rule of qualityRulesByLocale[locale] ?? []) {
    if (rule.paths && !rule.paths.test(relativePath)) continue;
    output = output.replace(rule.pattern, rule.replacement);
  }
  output = replacePhrases(output, replacementEntriesByFile[`fern/translations/${locale}/${relativePath}`]);
  output = applyApprovedCoreCopy(output, locale, relativePath);
  output = polishPredictionCopy(output, locale, relativePath);
  output = polishLaunchMaterials(output, locale, relativePath);
  return output;
}

const forbiddenChecksByLocale = {
  de: [
    /Ordnungstypen/,
    /Optionen & Veranstaltungen/,
    /Randregeln/,
    /Unterschrift der Anfrage/,
  ],
  ru: [
    /API звонки/,
    /"Порядок"/,
    /"Положение"/,
    /Вечные контракты/,
    /Механика рычага/,
    /Правила маржины/,
  ],
  fr: [
    /prime (?:sur les|d['’]?) insectes/i,
    /"Poste"/,
    /Modules de Moteur et Core Correspondants/,
  ],
  it: [/Take Profitto/, /Moduli Motore e Core Abbinati/],
  "es-419": [
    /Recompensas? por Insectos/i,
    /Motor de Coincidencia y Módulos Básicos/,
  ],
  "es-ES": [
    /Recompensas? por Insectos/i,
    /Emparejamiento de Motores y Módulos Básicos/,
  ],
  "pt-BR": [
    /(?:Recompensa|Caça) por Insetos/i,
    /Sistema de Troca de Marca Branca/,
  ],
  "pt-PT": [
    /(?:Recompensa|Caça) por Insetos/i,
    /Sistema de Troca de Marca Branca/,
  ],
  id: [/Sistem Pertukaran Label Putih/, /[Kk]ontrak abadi/],
  pl: [
    /nagrod(?:y|ę) (?:za|na) robaki/i,
    /Dowiedz sięWebSocket/,
    /System wymiany białej etykiety/,
    /[Kk]ontrakty wieczyste/,
    /[Tt]ypy zamówień/,
  ],
  vi: [
    /"Thứ tự"/,
    /[Tt]ính tương đồng/,
    /Trao đổi nhãn trắng/,
    /[Hh]ợp đồng [Vv]ĩnh viễn/,
  ],
  "zh-TW": [
    /(?:昆蟲|蟲子)(?:懸賞|賞金)計畫/,
    /"秩序"/,
    /"職位"/,
    /永久合約/,
    /白標交換/,
    /階冪性/,
    /冪性/,
    /網(?:路)?鉤/,
  ],
  ja: [/永久契約/, /ホワイトラベル交換/, /空席/, /清算行動/, /冪性/],
  ko: [
    /영구 계약/,
    /계급 및 직책/,
    /수업료 구조/,
    /API Key 경영/,
    /공석/,
    /등대성/,
  ],
  ar: [
    /مكافآت الحشرات/,
    /"الترتيب"/,
    /"الموقع"/,
    /Idemopency/,
    /توقيع طلبات التوقيع/,
    /نظام التبادل الأبيض/,
  ],
  uk: [/Система обміну білими марками/, /Механіка важеля/],
  tr: [
    /Beyaz etiketli değişim sistemi/,
    /Sürekli Sözleşmeler/,
    /[Ss]ipariş [Tt]ür/,
    /Risk ve Tasfiye Etme/,
  ],
  el: [
    /Σύστημα [Αα]νταλλαγής [Λλ]ευκής [Εε]τικέτας/,
    /[Ττ]ύποι [Ππ]αραγγελιών/,
    /Αίτημα υπογραφής/,
  ],
};
const agentCardForbiddenChecksByLocale = {
  vi: [/Idmpotency/],
  "zh-TW": [/Webhook 與冪性/],
};
// In these guides "bug" is a vulnerability and "reporter" is the person
// who disclosed it. Limit these checks to the relevant copy and navigation.
const securityReportingErrors = {
  ar: /للمراسل|^## مشاكل النقل$|خطوات التكاثر/m,
  de: /an den Reporter|^## Übertragene Probleme$|Fortpflanzungsschritte/m,
  "es-419": /por Bichos|al reportero/i,
  "es-ES": /por Bichos|al reportero/i,
  fr: /au journaliste|prime d[’']insectes/i,
  id: /Hadiah Serangga/i,
  it: /al giornalista|Taglia per Insetti/i,
  ja: /記者への|^## 再移植版の問題点$|一般的な積分問題/m,
  ko: /벌레 현상금|기자에게|^## 재전송 문제점$|일반적인 적분 문제/m,
  pl: /reporterowi/i,
  "pt-BR": /ao repórter/i,
  "pt-PT": /ao repórter/i,
  ru: /за (?:насекомых|жучки)|репортёру|мер по рекультивации/i,
  tr: /Muhabirine/,
  uk: /за жуки|репортеру/i,
  vi: /phóng viên/i,
  "zh-TW": /向記者|^## 可重裝問題$|建議投稿詳情|再生步驟/m,
};
// A better price need not be higher. A limit order can also be filled
// immediately, and triggering it does not guarantee execution.
const orderExecutionGuides = /^docs\/pages\/(?:getting-started\/trading-workflow|trading\/(?:order-types|take-profit-stop-loss))\.mdx$/;
const orderExecutionErrors = {
  ar: /لا يجوز ملؤه فورا|أمر السوق أو النهاية|يظل شاغر|^## ترتيب الحدود$/m,
  de: /und kann nicht ausgeführt werden|sofort besetzt werden|bis es besetzt oder abgesagt wird|^## Marktordnung$/m,
  el: /παραμείνει απλήρωτη|ξεκουραστεί στο βιβλίο/,
  "es-419": /No puede llenarse de inmediato/,
  "es-ES": /No puede ser rellenado inmediatamente/,
  fr: /Ne peut pas être rempli immédiatement|se reposer dans le carnet/,
  id: /Tidak dapat langsung diisi|Tatanan pasar bergantung|diistirahatkan di buku/,
  it: /prezzo specificato o superiore|Non può essere riempito immediatamente/,
  ja: /指定された価格以上でのみ|営業を続ける場合|^## 利益剥削/m,
  ko: /지정된 가격이나 그 이상|지정된 가격에서만 거래|영업 상태를 유지|하가 주문|^## 한가 주문$/m,
  pl: /określonej cenie lub wyższej|książce zamówień/,
  "pt-BR": /Não pode ser preenchido imediatamente/,
  "pt-PT": /preço especificado ou superior|Não pode ser preenchido imediatamente/,
  ru: /указанной цене или выше|Не может быть заполнено сразу|отдохнуть в книге заказов|отдыхнуть в книге заказов/,
  tr: /Sipariş defterinde dinlenebilir|^## Piyasa Sıralaması$/m,
  uk: /вказаною ціною або вище|Не може бути заповнений одразу|відпочивати в книзі замовлень/,
  vi: /Không được điền ngay lập tức/,
  "zh-TW": /指定價格或更高價格|持續營業，直到報滿|不會立即填滿/,
};
const markPriceGuides = /^docs\/pages\/(?:getting-started\/trading-workflow|trading\/(?:margin-rules|leverage-mechanics|risk-and-liquidations))\.mdx$/;
const marginGuides = /^docs\/pages\/(?:getting-started\/trading-workflow|trading\/(?:margin-rules|leverage-mechanics|risk-and-liquidations|perpetual-contracts))\.mdx$/;
const scopedForbiddenChecksByLocale = {
  ar: [{
    pattern: /تكامل المركز والتطبيق/,
    paths: /^docs\.yml$/,
  }, {
    pattern: /^(?!<span )[^\n]*(?:مارك برايس|تدر على المخلفات|فتح وظيفة عند التنفيذ)/m,
    paths: markPriceGuides,
  }],
  pl: [{
    // A trading position is not a job vacancy, and margin is collateral here.
    pattern: /^(?!<span )[^\n]*(?:margines|otwarcia stanowiska|wolnego stanowiska|marża konserwacyjna|Dostępna marża może być wykorzystana tylko)/im,
    paths: marginGuides,
  }],
  ru: [{
    pattern: /Условия и позиции/,
    paths: /^docs\.yml$/,
  }, {
    pattern: /^(?!<span )[^\n]*(?:Марка Прайс|Марка цена|на основе цены марки|Вечный сч[её]т)/im,
    paths: markPriceGuides,
  }],
  uk: [{
    pattern: /Умови та позиції/,
    paths: /^docs\.yml$/,
  }, {
    pattern: /^(?!<span )[^\n]*(?:Марка Прайс|Марка ціна|на основі ціни марки|Оновлення поля та PnL)/im,
    paths: markPriceGuides,
  }],
  "zh-TW": [
    {
      pattern: /^(?!<span )[^\n]*(?:先進行重複事件|若事件可能未被漏接|若私人事件未被遺漏)/m,
      paths: /^docs\/pages\/developer-api\/websocket\/(?:private-user-channel|connection-subscription-and-heartbeat)\.mdx$/,
    },
    {
      pattern: /^(?!<span )[^\n]*(?:修會狀態|最大提領金額|未開放部位|駕駛命令證件|駕駛令證件|預設邊距模式)/m,
      paths: /^docs\/pages\/developer-api\//,
    },
    {
      // Older translated headings remain valid bookmark IDs on these pages.
      pattern: /^(?!<span )[^\n]*(?:初始利裕|維持利差|初始邊際|維持邊際|可用邊際|利潤餘額|交叉邊緣|孤立邊緣|利差比率|馬克·普萊斯|馬克價格|U 邊界永續合約|可無限期被扣押|永續永續)/m,
      paths: marginGuides,
    },
    {
      pattern: /^(?!<span )[^\n]*(?:執行死刑|倉位空缺|邊際與平均差|創客費|取樣者費用|出賽者費用|命令簿|費用與滑落|製作者訂單|顯示的匯率)/m,
      paths: /^docs\/pages\/(?:getting-started\/trading-workflow|trading\/(?:fees-and-slippage|fee-structure))\.mdx$/,
    },
    {
      pattern: /^## 利潤率\s*$/m,
      paths: /^docs\/pages\/trading\/margin-rules\.mdx$/,
    },
    {
      pattern: /價格變動約會使你的利潤率增加約5%/,
      paths: /^docs\/pages\/trading\/leverage-mechanics\.mdx$/,
    },
  ],
  fr: [
    {
      pattern: /Crochets et Idempotence/,
      paths: severeWebhookTerminologyPaths,
    },
  ],
  it: [
    {
      pattern: /Ragazz(?:i|ini) e Idempotenza/,
      paths: severeWebhookTerminologyPaths,
    },
  ],
};

export function findTranslationQualityIssues(content, locale, relativePath) {
  const issues = [];
  const agentOverview = agentSdkOverviewPath.test(relativePath);
  if (polishLaunchMaterials(content, locale, relativePath) !== content) issues.push("incorrect launch materials label");
  function check(pattern) {
    if (pattern.test(content)) issues.push(pattern.source);
  }
  forbiddenChecksByLocale[locale]?.forEach(check);
  if (securityReportingErrors[locale] && securityReportingPaths.test(relativePath)) {
    check(securityReportingErrors[locale]);
  }
  if (orderExecutionErrors[locale] && orderExecutionGuides.test(relativePath)) {
    check(orderExecutionErrors[locale]);
  }
  if (markPriceGuides.test(relativePath)) {
    // In these guides Mark Price is a market reference. A literal translation
    // can instead mean a nominal price or the price of a brand.
    check(/^(?!<span )[^\n]*(?:prix nominal|precio nominal|preço nominal|preço marcante|precio margen|prezzo di marca|Markenpreis|cen(?:a|ę|ie|y) marki\b)/imu);
  }
  if (relativePath === "docs/pages/trading/fees-and-slippage.mdx") {
    // The timing column describes an order fill. Several translators
    // interpret "execution" as carrying out a sentence in this short cell.
    check(/^\|[^|\n]+\|[ \t]*(?:عند الإعدام|(?:Nach|Während) der Hinrichtung|処刑(?:後|中に)|처형 (?:후|중)|(?:Po|Podczas) egzekucji|(?:После|Во время) казни|İdam sonrası|İcrada|(?:Після|Під час) страти|Khi thi hành|Trong quá trình thi hành án)[ \t]*\|/m);
  }
  // Status and account movements appear as short table labels. In isolation,
  // "Won" can become a currency, and "Settlement" can become a village.
  if (relativePath === "docs/pages/prediction/orders-statuses.mdx") {
    check(/^\|[ \t]*(?:Γουόν|ضائع|Hilang|잃어버린|Zaginiony|Загублений)[ \t]*\|/m);
  }
  if (/^docs\/pages\/prediction\/(?:workflow|transfers-ledger)\.mdx$/.test(relativePath)) {
    check(/^\|[ \t]*(?:مستعمرة|Siedlung|Asentamiento|Hunian|Insediamento|Osada|Povoado|Yerleşim|Поселення|Versöhnung|和解|화해|Pojednanie|Примирение|Примирення)[ \t]*\|/m);
  }
  if (/^docs\/pages\/developer-api\/(?:common-enums|rest-api\/position)\.mdx$/.test(relativePath)) {
    // In marginMode, value 1 means cross margin. A literal translation of
    // "cross" can instead describe a symbol or an unrelated action.
    check(/`1`\s+(?:十字架|십자가|thánh giá|salib|haç|крест|хрест|схрестя|скрест|Kreuz|σταυρός|cruz|cruzar|croix|croce|krzyż)(?=[,，、\s])/iu);
  }
  if (agentOverview) agentCardForbiddenChecksByLocale[locale]?.forEach(check);
  for (const rule of scopedForbiddenChecksByLocale[locale] ?? []) {
    if (rule.paths.test(relativePath)) check(rule.pattern);
  }
  issues.push(...findUnexpectedWordJoins(content, locale, relativePath));
  approvedMetadata[locale]?.[relativePath]?.forEach(({ line, missing }) => {
    if (!content.includes(line)) issues.push(missing);
  });
  for (const [, expected] of
    coreTextReplacementsByLocale[locale]?.[relativePath] ?? []) {
    if (!content.includes(expected)) {
      issues.push(`approved core copy is missing: ${expected}`);
    }
  }
  const agentIntro = approvedAgentOverviewIntroByLocale[locale];
  if (agentIntro && agentOverview && !content.includes(agentIntro)) {
    issues.push("approved Agent SDK introduction is missing");
  }
  return issues;
}

const replacementEntriesByFile = Object.fromEntries(Object.entries({
  // The Arabic position rule also matches the word for website. Restore
  // this label for both raw navigation generation and existing YAML.
  "fern/translations/ar/docs.yml": {
    "تكامل المركز والتطبيق": "تكامل الموقع والتطبيق",
  },
  "fern/translations/ja/docs.yml": {
    '"解決策"': '"ソリューション"',
    '"SDKs"': '"SDK"',
    '"6MM SDKs"': '"6MM SDK"',
    '"リソースと支援"': '"リソースとサポート"',
    '"6MM トレーディングソリューションズ"': '"6MM 取引ソリューション"',
    '"ホワイトラベル交換システム"': '"ホワイトラベル取引所システム"',
    '"コンプライアンス・ライセンスおよび取引技術"':
      '"コンプライアンス、ライセンス、取引技術"',
    '"コンプライアンスとローンチ"': '"コンプライアンスと本番公開"',
    '"生産開始チェックリスト"': '"本番公開チェックリスト"',
    '"トレーディングの基本"': '"取引の基本"',
    '"資産移転"': '"資産振替"',
    '"永久契約"': '"無期限契約"',
    '"レバレッジ・メカニクス"': '"レバレッジの仕組み"',
    '"マージンルール"': '"証拠金ルール"',
    '"階級と役職"': '"注文とポジション"',
    '"注文の種類"': '"注文タイプ"',
    '"利益確定/ストップロス"': '"利確・損切り"',
    '"料金とスリッピング"': '"手数料とスリッページ"',
    '"料金体系"': '"手数料体系"',
    '"統合設定"': '"接続準備"',
    '"環境と一般的な慣習"': '"環境と共通ルール"',
    '"秩序"': '"注文"',
    '"位置"': '"ポジション"',
    '"共通の列挙"': '"共通列挙型"',
    '"生産準備状態"': '"本番準備"',
    '"秘密と署名"': '"シークレットと署名"',
    '"ウェブフックと冪等性"': '"Webhook と冪等性"',
    '"埋め込みトークンの作成"': '"Embed Token を作成"',
    '"セキュリティと作戦"': '"セキュリティと運用"',
    '"ビジネス問い合わせ"': '"ビジネスに関するお問い合わせ"',
    '"支援"': '"サポート"',
  },
  "fern/translations/zh-TW/docs.yml": {
    '"SDKs"': '"SDK"',
    '"6MM SDKs"': '"6MM SDK"',
    '"安全性與合規"': '"安全與合規"',
    '"概述"': '"總覽"',
    '"架構與職責"': '"架構與職責邊界"',
    '"市場深度與利差"': '"市場深度與價差"',
    '"白標交換"': '"白標交易所"',
    '"白標交換系統"': '"白標交易所系統"',
    '"匹配引擎與核心模組"': '"撮合引擎與核心模組"',
    '"作戰控制台"': '"營運控制台"',
    '"合規與啟動"': '"合規與上線"',
    '"合規授權與交易技術"': '"合規牌照與交易技術"',
    '"授權支援"': '"牌照支援"',
    '"生產啟動清單"': '"正式上線檢查表"',
    '"永久合約"': '"永續合約"',
    '"勳章與職位"': '"訂單與倉位"',
    '"獲利了結/停損"': '"止盈／止損"',
    '"費用與滑落"': '"手續費與滑價"',
    '"收費結構"': '"費率結構"',
    '"公共端點"': '"公開端點"',
    '"秩序"': '"訂單"',
    '"職位"': '"倉位"',
    '"市場數據"': '"行情資料"',
    '"公共市場頻道"': '"公開行情頻道"',
    '"私人用戶通道"': '"私有使用者頻道"',
    '"常見的列舉"': '"常用列舉"',
    '"請求簽署"': '"請求簽章"',
    '"秘密與簽名"': '"密鑰與簽章"',
    '"Webhook 與冪性"': '"Webhook 與冪等"',
    '"建立嵌入令牌"': '"建立 Embed Token"',
    '"選項與活動"': '"參數與事件"',
    '"安全與行動"': '"安全與維運"',
    '"昆蟲懸賞計畫"': '"漏洞懸賞計畫"',
    '"條款與條件"': '"服務條款"',
    '"合作夥伴入職"': '"合作夥伴接入流程"',
    '"安全報告"': '"安全通報"',
    '"商業諮詢"': '"商務合作"',
    '"支持"': '"服務支援"',
    '"品牌與資產"': '"品牌與素材"',
    '"資產下載"': '"素材下載"',
  },
  "fern/translations/ja/docs/pages/home.mdx": {
    "APIs、SDKs": "API、SDK",
    "ホワイトラベル取引、機関の流動性": "ホワイトラベル取引所、機関投資家向け流動性",
    ">解決策を選ぶ<": ">ソリューションを選ぶ<",
    ">SDKsを見る<": ">SDK を見る<",
    "<span>ホワイトラベル交換</span>": "<span>ホワイトラベル取引所</span>",
    "<span>機関投資家の流動性</span>": "<span>機関投資家向け流動性</span>",
    "<span>SDKs</span>": "<span>SDK</span>",
    "<strong>選べ</strong>": "<strong>選定</strong>",
    "<strong>理解してください</strong>": "<strong>理解</strong>",
    "<strong>開局</strong>": "<strong>本番公開</strong>",
    "永久契約、注文、マージン": "無期限契約、注文、証拠金",
    "ビジネス目標を組み込み取引、ホワイトラベル取引、流動性、またはコンプライアンスおよびライセンスサポートにマッピングしてください。":
      "ビジネス目標を、組み込み取引、ホワイトラベル取引所、流動性、コンプライアンスおよびライセンス支援の各選択肢に対応付けます。",
    "APIs、Trading Widget SDK、Agent SDKsを使って":
      "API、Trading Widget SDK、Agent SDK を使って",
    "セキュリティ、ウェブフック": "セキュリティ、Webhook",
    '<h2 id="start-by-goal">スタートバイゴール</h2>':
      '<h2 id="start-by-goal">目的別に探す</h2>',
    "既存のアプリ、ウォレット、証券ポータル、ビジネスシステムに永続取引を追加しましょう。":
      "既存のアプリ、ウォレット、証券会社ポータル、ビジネスシステムに無期限契約の取引機能を追加します。",
    'title="ホワイトラベル交換システム"': 'title="ホワイトラベル取引所システム"',
    '<h2 id="enter-by-team">チーム別エントリー</h2>':
      '<h2 id="enter-by-team">チーム別に探す</h2>',
    'title="製品と運営"': 'title="プロダクトと運用"',
    'title="リソースと支援"': 'title="リソースとサポート"',
    "REST APIs": "REST API",
    "Agent SDKs": "Agent SDK",
    "API 通話モデル": "API 呼び出しモデル",
    "生産責任": "本番運用時の責任",
    "リソースと支援": "リソースとサポート",
    '<h2 id="launch-readiness">発射準備</h2>':
      '<h2 id="launch-readiness">本番公開の準備</h2>',
  },
  "fern/translations/zh-TW/docs/pages/home.mdx": {
    "解決方案、 APIs、 SDKs": "解決方案、API、SDK",
    "白標交易、機構流動性": "白標交易所、機構級流動性",
    "生產線上線前": "正式上線前",
    "機構級流動性、 API / SDK": "機構級流動性、API / SDK",
    ">查看 SDKs<": ">查看 SDK<",
    "<span>白標交換</span>": "<span>白標交易所</span>",
    "<span>合規與執照</span>": "<span>合規與牌照支援</span>",
    "<span>SDKs</span>": "<span>SDK</span>",
    "使用 APIs、 Trading Widget SDK和 Agent SDKs":
      "使用 API、Trading Widget SDK 與 Agent SDK",
    "<strong>明白</strong>": "<strong>理解</strong>",
    "<strong>發射</strong>": "<strong>上線</strong>",
    "清算行為": "清算機制",
    "準備安全、webhook、品牌資產、支援切換及生產準備檢查。":
      "完成安全性、Webhook、品牌素材、支援交接與生產就緒檢查。",
    '<h2 id="start-by-goal">起始至目標</h2>':
      '<h2 id="start-by-goal">按目標開始</h2>',
    'title="白標交換系統"': 'title="白標交易所系統"',
    '<h2 id="enter-by-team">依團隊輸入</h2>':
      '<h2 id="enter-by-team">按團隊瀏覽</h2>',
    '<h2 id="enter-by-team">依隊伍報名</h2>':
      '<h2 id="enter-by-team">按團隊瀏覽</h2>',
    "REST APIs": "REST API",
    "Agent SDKs": "Agent SDK",
    "API 通話模式": "API 呼叫模型",
    "安全性與合規": "安全與合規",
    'title="資產下載"': 'title="素材下載"',
    "參賽橫幅": "入口橫幅",
    "卡片輸入素材": "卡片入口素材",
    '<h2 id="launch-readiness">發射準備</h2>':
      '<h2 id="launch-readiness">正式上線準備</h2>',
  },
}).map(([file, replacements]) => [file, Object.entries(replacements)]));

if (isMain) {
  let replacements = 0;
  const updates = new Map();
  function nativeHeading(value) {
    if (!value.startsWith("<h")) return value;
    return value.replace(
      /^<h([2-6]) id="[^"]+">([^<]+)<\/h[2-6]>$/,
      (_, level, text) => "#".repeat(Number(level)) + " " + text,
    );
  }

  for (const [relativePath, entries] of Object.entries(replacementEntriesByFile)) {
    const filePath = path.join(projectRoot, relativePath);
    const original = readFileSync(filePath, "utf8");
    let content = original;
    for (const [from, to] of entries) {
      const heading = nativeHeading(from);
      if (!content.includes(from) && (heading === from || !content.includes(heading))) continue;
      const parts = content.split(from);
      const next = parts.join(to).split(heading).join(nativeHeading(to));
      if (next !== content) {
        replacements += parts.length - 1;
        content = next;
      }
    }
    if (content !== original) updates.set(filePath, { original, output: content });
  }

  for (const locale of locales.filter((item) => !item.default)) {
    const localeRoot = translationPath(locale.code);
    const files = await listDocumentationFiles(localeRoot, name => name === "docs.yml" || name.endsWith(".mdx"));
    for (const relativePath of files) {
      const filePath = path.join(localeRoot, relativePath);
      const content = updates.get(filePath)?.output ?? readFileSync(filePath, "utf8");
      const polished = polishMachineTranslation(content, locale.code, relativePath);
      if (polished !== content) {
        replacements += 1;
        updates.set(filePath, { original: updates.get(filePath)?.original ?? content, output: polished });
      }
    }
  }

  // Finish reading and transforming every locale before replacing any document.
  for (const [filePath, { original, output }] of updates) {
    if (output !== original) await writeGeneratedFile(filePath, output);
  }

  console.log(
    `Applied ${replacements} direct terminology improvements to translations.`,
  );
}
