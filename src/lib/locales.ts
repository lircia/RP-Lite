export const languages = [
  { code: "en", label: "English" },
  { code: "zh", label: "简体中文" },
  { code: "ja", label: "日本語" },
  { code: "zh-TW", label: "繁體中文" }
] as const;

export type LanguageCode = (typeof languages)[number]["code"];
type Language = LanguageCode;

export function isLanguageCode(value: string): value is LanguageCode {
  return languages.some((language) => language.code === value);
}

export function languageForTag(value: string): LanguageCode | undefined {
  const tag = value.toLowerCase().replaceAll("_", "-");
  if (tag === "zh-tw" || tag === "zh-hk" || tag === "zh-mo" || tag.includes("hant")) return "zh-TW";
  const base = tag.split("-")[0];
  if (base === "zh") return "zh";
  return languages.find(({ code }) => code.toLowerCase() === base)?.code;
}

export function languageForCountry(country: string): LanguageCode {
  const code = country.toUpperCase();
  if (code === "CN") return "zh";
  if (["TW", "HK", "MO"].includes(code)) return "zh-TW";
  if (code === "JP") return "ja";
  return "en";
}
const words: Record<Language, Record<string, string>> = {
  en: {
    search: "Search", empty: "This folder is empty", video: "Video", audio: "Audio",
    download: "Download", password: "Password", signIn: "Sign in", close: "Close", create: "Add item", delete: "Delete",
    type: "Type", media: "Media", home: "Home", settings: "Settings", wrong: "Password is incorrect.",
    name: "Name", h5: "H5 / Movi", file: "File", updated: "Updated", size: "Size", source: "Media URL", subtitle: "Subtitle URL",
    subtitles: "Subtitles / LRC", subtitlePrimary: "Primary subtitle", subtitleSecondary: "Secondary subtitle", subtitleTertiary: "Tertiary subtitle",
    subtitleTrack: "External subtitles", noLyrics: "No lyrics available", logout: "Sign out", mounted: "Mounted items",
    created: "Item saved.", deleteConfirm: "Delete this item?", back: "Back to library", openFolder: "Open folder",
    subfolder: "Subfolder (optional)", readOnly: "Full database · Read only", requestFailed: "The request failed. Please try again.",
    disclaimer: "Disclaimer and copyright notices",
    resources: "Resources and links made available through this website are collected from publicly accessible sources on the Internet by the site operator or visitors. A listing does not imply that the website owns or has licensed the material. Copyright and other rights remain with their respective holders.",
    complaints: "If you believe a specific listing infringes your rights, contact the administrator of this website and include the page URL, identification of the work, and information reasonably sufficient to establish your rights. The administrator may review the notice and, where appropriate, remove or disable the listing.",
    responsibility: "This website is independently deployed using a template from a public repository. The repository owner and contributors do not select, review, or manage resources mounted in this deployment. To the extent permitted by law, the software and listings are provided as is, without guarantees of legality, accuracy, or availability. Visitors are responsible for their use of third-party resources. Nothing in this notice excludes liability that cannot lawfully be excluded."
  },
  zh: {
    search: "搜索", empty: "此文件夹为空", video: "视频", audio: "音频",
    download: "下载", password: "密码", signIn: "登录", close: "关闭", create: "添加条目", delete: "删除",
    type: "类型", media: "媒体", home: "首页", settings: "设置", wrong: "密码错误。",
    name: "文件名", h5: "H5 / Movi", file: "文件", updated: "更新时间", size: "大小", source: "媒体地址", subtitle: "字幕地址",
    subtitles: "多字幕 / LRC", subtitlePrimary: "主字幕", subtitleSecondary: "次先字幕", subtitleTertiary: "再先字幕",
    subtitleTrack: "外挂字幕", noLyrics: "暂无歌词", logout: "退出", mounted: "已挂载条目",
    created: "条目已保存。", deleteConfirm: "删除此条目？", back: "返回媒体库", openFolder: "进入目录",
    subfolder: "下级目录（选填）", readOnly: "完整版数据库 · 只读", requestFailed: "请求失败，请重试。",
    disclaimer: "免责声明与权利通知",
    resources: "本站展示的资源及链接由网站搭建者或访问者从互联网公开渠道搜集、整理。本站展示或索引相关内容，不代表本站拥有相应权利或已取得授权。相关著作权及其他合法权利归各权利人所有。",
    complaints: "如您认为本站某一条目侵犯您的合法权益，请联系本网站管理者，并提供涉事页面地址、作品信息及可合理证明权利归属的材料。网站管理者或许将在收到通知后核实，并在适当情况下移除相关条目或停止提供访问。",
    responsibility: "本站使用公共仓库提供的模板独立搭建。仓库所有者及贡献者不参与本实例资源的搜集、审核或管理。在法律允许的范围内，软件和资源索引按现状提供，不对资源的合法性、准确性或可用性作出保证；访问者应自行承担其使用第三方资源的责任。本声明不排除依法不得排除的责任。"
  },
  ja: {
    search: "検索", empty: "このフォルダーは空です", video: "動画", audio: "音声",
    download: "ダウンロード", password: "パスワード", signIn: "ログイン", close: "閉じる", create: "項目を追加", delete: "削除",
    type: "種類", media: "メディア", home: "ホーム", settings: "設定", wrong: "パスワードが正しくありません。",
    name: "ファイル名", h5: "H5 / Movi", file: "ファイル", updated: "更新日時", size: "サイズ", source: "メディア URL", subtitle: "字幕 URL",
    subtitles: "複数字幕 / LRC", subtitlePrimary: "第1字幕", subtitleSecondary: "第2字幕", subtitleTertiary: "第3字幕",
    subtitleTrack: "外部字幕", noLyrics: "歌詞はありません", logout: "ログアウト", mounted: "マウント済み項目",
    created: "保存しました。", deleteConfirm: "この項目を削除しますか？", back: "ライブラリへ戻る", openFolder: "フォルダーを開く",
    subfolder: "サブフォルダー（任意）", readOnly: "完全版データベース · 読み取り専用", requestFailed: "リクエストに失敗しました。再試行してください。",
    disclaimer: "免責事項と著作権に関する通知",
    resources: "本サイトの資料やリンクは、運営者または利用者がインターネット上の公開情報から収集したものです。掲載は権利の保有や許諾の取得を意味せず、著作権その他の権利は各権利者に帰属します。",
    complaints: "権利侵害と思われる項目がある場合は、該当ページの URL、作品を特定できる情報、権利を確認できる資料を添えて本サイトの管理者にご連絡ください。管理者は通知の受領後に確認し、適切な場合には掲載を削除または停止する場合があります。",
    responsibility: "本サイトは公開リポジトリのテンプレートを使用して独立に運営されています。リポジトリの所有者および貢献者は、本サイトで扱う資料の選定、審査、管理には関与しません。法令で認められる範囲で、ソフトウェアと掲載情報は現状のまま提供され、合法性、正確性、利用可能性を保証しません。第三者の資料は利用者の責任で利用してください。法令上免除できない責任は対象外です。"
  },
  "zh-TW": {
    search: "搜尋", empty: "此資料夾是空的", video: "影片", audio: "音訊",
    download: "下載", password: "密碼", signIn: "登入", close: "關閉", create: "新增項目", delete: "刪除",
    type: "類型", media: "媒體", home: "首頁", settings: "設定", wrong: "密碼錯誤。",
    name: "檔案名稱", h5: "H5 / Movi", file: "檔案", updated: "更新時間", size: "大小", source: "媒體網址", subtitle: "字幕網址",
    subtitles: "多字幕 / LRC", subtitlePrimary: "主字幕", subtitleSecondary: "次先字幕", subtitleTertiary: "再先字幕",
    subtitleTrack: "外掛字幕", noLyrics: "暫無歌詞", logout: "登出", mounted: "已掛載項目",
    created: "項目已儲存。", deleteConfirm: "刪除此項目？", back: "返回媒體庫", openFolder: "開啟資料夾",
    subfolder: "下層資料夾（選填）", readOnly: "完整版資料庫 · 唯讀", requestFailed: "請求失敗，請重試。",
    disclaimer: "免責聲明與權利通知",
    resources: "本站呈現的資源與連結由網站架設者或訪客從網際網路的公開管道蒐集及整理。本站提供索引或連結，不代表本站擁有相關權利或已取得授權。著作權及其他合法權利仍歸各權利人所有。",
    complaints: "如您認為某個項目侵害您的合法權益，請聯絡本網站管理者，並提供涉事頁面網址、作品資訊及足以合理證明權利歸屬的資料。網站管理者或許將於收到通知後查證，並於適當情況下移除相關項目或停止提供存取。",
    responsibility: "本站使用公開儲存庫提供的模板獨立架設。儲存庫所有者及貢獻者不參與本網站資源的蒐集、審核或管理。在法律允許的範圍內，軟體及資源索引按現狀提供，並不保證資源的合法性、正確性或可用性；訪客須自行負責其使用第三方資源的行為。本聲明不排除依法不得排除的責任。"
  }
};

export const english = words.en;

export function translationsForLanguage(language: LanguageCode): Record<string, string> {
  return { ...english, ...words[language] };
}

export function languageOptionsHtml(): string {
  return languages.map(({ code, label }) => `<option value="${code}">${label}</option>`).join("");
}

function savedLanguage() {
  let local = "";
  let cookie = "";
  try { local = localStorage.getItem("rp_l") || ""; } catch { /* Storage can be unavailable in private contexts. */ }
  cookie = document.cookie.match(/(?:^|;\s*)rp_l=(en|zh|ja|zh-TW)(?:;|$)/)?.[1] || "";
  return isLanguageCode(local) ? local : isLanguageCode(cookie) ? cookie : undefined;
}

function saveLanguage(language: LanguageCode) {
  try { localStorage.setItem("rp_l", language); } catch { /* Keep the cookie fallback. */ }
  document.cookie = "rp_l=" + language + "; Path=/; Max-Age=31536000; SameSite=Lax";
}

export function setupLanguage(onChange?: () => void) {
  const select = document.querySelector("#language") as HTMLSelectElement | null;
  if (!select) return (key: string) => english[key] ?? key;
  const saved = savedLanguage();
  let language: LanguageCode = saved || languageForTag(navigator.language || "") || "en";
  const translate = (key: string) => words[language][key] ?? english[key] ?? key;
  const apply = () => {
    select.value = language;
    document.documentElement.lang = language === "zh" ? "zh-CN" : language;
    for (const node of document.querySelectorAll("[data-i18n]")) {
      node.textContent = translate((node as HTMLElement).dataset.i18n!);
    }
    for (const node of document.querySelectorAll("[data-i18n-placeholder]")) {
      (node as HTMLInputElement).placeholder = translate((node as HTMLElement).dataset.i18nPlaceholder!);
    }
  };
  apply();
  select.addEventListener("change", () => {
    if (!isLanguageCode(select.value)) return;
    language = select.value;
    saveLanguage(language);
    apply();
    onChange?.();
  });

  if (!saved) {
    fetch("/api/public/geo", { headers: { accept: "application/json" } })
      .then((response) => response.json() as Promise<{ ok?: boolean; lang?: string }>)
      .then((data) => {
        if (!data.ok || !data.lang || !isLanguageCode(data.lang) || savedLanguage()) return;
        language = data.lang;
        document.cookie = "rp_l=" + language + "; Path=/; Max-Age=31536000; SameSite=Lax";
        apply();
        onChange?.();
      })
      .catch(() => undefined);
  }
  return translate;
}
