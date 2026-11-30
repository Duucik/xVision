// Shared by the two URL fields and by Electron when it opens a stream.
const vkLinks = (() => {
  const vkHost = /(?:^|\.)(?:vkvideo\.ru|vk\.com|vk\.ru)$/i;
  const videoPath = /^\/?(live|video|clip)(-?\d+_\d+)\/?$/i;

  function parse(input) {
    const text = String(input || '').trim();
    const candidate = /^[\w.-]+\.[a-z]{2,}\//i.test(text) ? 'https://' + text : text;
    if (/\s/.test(candidate)) return { text };
    let url;
    try { url = new URL(candidate); } catch { return { text }; }
    if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.port) return { text };
    if (!vkHost.test(url.hostname) || url.hostname === 'live.vkvideo.ru') return { text: candidate };

    // VK can open a video over a group, feed or catalog. The z parameter identifies the selected video.
    const selected = (url.searchParams.get('z') || '').split('/')[0];
    const match = selected.match(videoPath) || url.pathname.replace(/[,.)»]+$/, '').match(videoPath);
    if (match) {
      const params = new URLSearchParams(url.search);
      params.delete('z');
      const suffix = params.size ? '?' + params : '';
      return {
        text: 'https://vkvideo.ru/' + match[1].toLowerCase() + match[2] + suffix,
        loader: 'https://vk.com/video' + match[2] + suffix,
      };
    }
    if (url.pathname === '/video_ext.php' && /^-?\d+$/.test(url.searchParams.get('oid') || '') && /^\d+$/.test(url.searchParams.get('id') || '')) {
      // The embed hash may grant access. Keep it and the embed route together.
      const params = new URLSearchParams({ oid: url.searchParams.get('oid'), id: url.searchParams.get('id') });
      for (const [key, value] of url.searchParams) {
        if (key !== 'id' && key !== 'oid') params.append(key, value);
      }
      const embed = 'https://vkvideo.ru/video_ext.php?' + params;
      return { text: embed, loader: embed };
    }
    return { text: candidate, missingVideo: true };
  }

  function fromClipboard(value) {
    const text = String(value || '').trim();
    if (!/\s/.test(text)) return parse(text).text;
    const urls = text.match(/https?:\/\/[^\s<>"]+/gi) || [];
    if (urls.length === 1) {
      const match = parse(urls[0]);
      if (match.loader) return match.text;
    }
    return text;
  }

  return { parse, fromClipboard };
})();
if (typeof module !== 'undefined') module.exports = vkLinks;
