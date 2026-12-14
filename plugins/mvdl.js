const axios = require("axios");
const config = require('../config');
const { cmd } = require("../command");
const NodeCache = require("node-cache");
const movieCache = new NodeCache({ stdTTL: 100, checkperiod: 120 });

cmd({
  pattern: "sinhalacartoons",
  alias: ["cartoon"],
  react: "🎬",
  filename: __filename
}, async (conn, mek, m, { from, q }) => {

  if (!q) {
    return await conn.sendMessage(from, {
      text: "Use: .sinhalacartoons <cartoon name>"
    }, { quoted: mek });
  }

  try {
    const cacheKey = `sinhalacartoons_${q.toLowerCase()}`;
    let data = movieCache.get(cacheKey);

    if (!data) {
      const url = `https://m-api-five.vercel.app/movie/sinhalacartoons/search?text=${encodeURIComponent(q)}`;
      const res = await axios.get(url);
      data = res.data;

      if (!data.status || !data.result?.length) {
        throw new Error("No results found for your query.");
      }

      movieCache.set(cacheKey, data);
    }

    const movieList = data.result.map((m, i) => ({
      number: i + 1,
      title: m.title,
      link: m.link,
      image: m.image,
      quality: m.quality,
      rating: m.rating,
      category: m.category
    }));

    let textList = "🔢 𝑅𝑒𝑝𝑙𝑦 𝐵𝑒𝑙𝑜ｗ 𝑁𝑢𝑚𝑏𝑒𝑟\n━━━━━━━━━━━━━━━━━\n\n";
    movieList.forEach((m) => {
      textList += `🔸 *${m.number}. ${m.title}*\n`;
    });
    textList += "\n💬 *Reply with number to view details.*";

    const sentMsg = await conn.sendMessage(from, {
      text: `*🔍 𝑺𝑰𝑵𝑯𝑨𝑳𝑨 𝑪𝑨𝑹𝑻𝑶𝑶𝑵𝑺 𝑺𝑬𝑨𝑹𝑪𝑯 🎥*\n\n${textList}\n\n> Powered by 𝙳𝙰𝚁𝙺-𝙺𝙽𝙸𝙶𝙷𝚃-𝚇𝙼𝙳`
    }, { quoted: mek });

    const movieMap = new Map();

    const listener = async (update) => {
      const msg = update.messages?.[0];
      if (!msg?.message) return;

      const ext = msg.message.extendedTextMessage;
      const replyText = (ext?.text || msg.message.conversation || "").trim();
      const repliedId = ext?.contextInfo?.stanzaId;

      if (!replyText || !repliedId) return;

      if (replyText.toLowerCase() === "done") {
        conn.ev.off("messages.upsert", listener);
        return conn.sendMessage(from, { text: "✅ *Cancelled.*" }, { quoted: msg });
      }

      try {
        if (repliedId === sentMsg.key.id) {
          const num = parseInt(replyText);
          const selected = movieList.find(m => m.number === num);
          if (!selected) {
            return conn.sendMessage(from, { text: "*Invalid Number.*" }, { quoted: msg });
          }

          await conn.sendMessage(from, { react: { text: "🎯", key: msg.key } });

          const movieUrl = `https://m-api-five.vercel.app/movie/sinhalacartoons/details?url=${encodeURIComponent(selected.link)}`;
          const movieRes = await axios.get(movieUrl);
          const movie = movieRes.data.result;

          const directDllinks = movie?.dllinks?.filter(d => d.dllink && !d.dllink.includes("t.me")) || [];
          if (!directDllinks.length && movie?.streamUrl && !movie.streamUrl.includes("t.me")) {
            directDllinks.push({
              option: "Direct Download Link",
              quality: selected.quality || "HD",
              dllink: movie.streamUrl
            });
          }

          const episodes = (movie?.episodes || []).map((ep, idx) => {
            const epLinks = ep.dllinks?.filter(d => d.dllink && !d.dllink.includes("t.me")) || [];
            if (!epLinks.length && ep.streamUrl && !ep.streamUrl.includes("t.me")) {
              epLinks.push({
                option: "Direct Download Link",
                quality: ep.title || `Episode ${ep.episode || idx + 1}`,
                dllink: ep.streamUrl
              });
            }
            return {
              number: idx + 1,
              episode: ep.episode || String(idx + 1).padStart(2, "0"),
              title: ep.title || `Episode ${idx + 1}`,
              downloads: epLinks
            };
          }).filter(ep => ep.downloads.length > 0);

          if (!directDllinks.length && !episodes.length) {
            return conn.sendMessage(from, { text: "*No download links available.*" }, { quoted: msg });
          }

          let info =
            `🎬 *${movie?.title}*\n\n` +
            `⭐ *Rating:* ${selected.rating || "N/A"}\n` +
            `🎞️ *Quality:* ${selected.quality || "N/A"}\n` +
            `📂 *Category:* ${movie?.category || "N/A"}\n\n`;

          let mode = "movie";
          let items = [];

          if (episodes.length) {
            mode = "series";
            items = episodes;
            info += `📺 *Episodes:* 📥\n\n`;
            episodes.forEach((ep) => {
              info += `♦️ ${ep.number}. *${ep.title}*\n`;
            });
            info += "\n🔢 *Reply with episode number to download.*";
          } else {
            mode = "movie";
            items = directDllinks;
            info += `🎥 *𝑫𝒐𝒘𝒏𝒍𝒐𝒂𝒅 𝑳𝒊𝒏𝒌𝒔:* 📥\n\n`;
            directDllinks.forEach((d, i) => {
              info += `♦️ ${i + 1}. *${selected.quality}* (${d.option || "Direct Download Link"})\n`;
            });
            info += "\n🔢 *Reply with number to download.*";
          }

          const movieImage = movie?.image || selected.image;
          
          const downloadMsg = await conn.sendMessage(from, {
          image: { url: movieImage },
          caption: info
         }, { quoted: msg });
          
          movieMap.set(downloadMsg.key.id, { selected, movie, mode, items });
        }

        else if (movieMap.has(repliedId)) {
          const { selected, movie, mode, items } = movieMap.get(repliedId);
          const num = parseInt(replyText);

          if (mode === "series") {
            const chosenEp = items[num - 1];
            if (!chosenEp) {
              return conn.sendMessage(from, { text: "*Invalid episode number.*" }, { quoted: msg });
            }

            await conn.sendMessage(from, { react: { text: "📥", key: msg.key } });

            const chosen = chosenEp.downloads[0];

            await conn.sendMessage(from, {
              document: { url: chosen.dllink },
              mimetype: "video/mp4",
              fileName: `${movie?.title || selected.title} - ${chosenEp.title}.mp4`,
              caption: `🎬 *${movie?.title || selected.title}*\n📺 *${chosenEp.title}*\n\n> Powered by 𝙳𝙰𝚁𝙺-𝙺𝙽𝙸𝙶𝙷𝚃-𝚇𝙼𝙳`
            }, { quoted: msg });
          } else {
            const chosen = items[num - 1];
            if (!chosen) {
              return conn.sendMessage(from, { text: "*Invalid number.*" }, { quoted: msg });
            }

            await conn.sendMessage(from, { react: { text: "📥", key: msg.key } });

            await conn.sendMessage(from, {
              document: { url: chosen.dllink },
              mimetype: "video/mp4",
              fileName: `${movie?.title || selected.title} - ${selected.quality}.mp4`,
              caption: `🎬 *${movie?.title || selected.title}*\n🎥 *${selected.quality}*\n\n> Powered by 𝙳𝙰𝚁𝙺-𝙺𝙽𝙸𝙶𝙷𝚃-𝚇𝙼𝙳`
            }, { quoted: msg });
          }
        }
      } catch (err) {
        await conn.sendMessage(from, { text: `*Error:* ${err.message}` }, { quoted: msg });
      }
    };

    conn.ev.on("messages.upsert", listener);

  } catch (err) {
    await conn.sendMessage(from, { text: `*Error:* ${err.message}` }, { quoted: mek });
  }
});

cmd({
  pattern: "moviepro",
  alias: ["mpro"],
  react: "🎬",
  filename: __filename
}, async (conn, mek, m, { from, q }) => {

  if (!q) return await conn.sendMessage(from, { text: "Use: .moviepro <movie name>" }, { quoted: mek });

  try {
    const cacheKey = `moviepro_${q.toLowerCase()}`;
    let data = movieCache.get(cacheKey);

    if (!data) {
      const url = `https://m-api-five.vercel.app/movie/moviebox/search?text=${encodeURIComponent(q)}`;
      const res = await axios.get(url);
      
      data = res.data;

      if (!data.status || !data.result?.results?.length) throw new Error("No results found.");

      movieCache.set(cacheKey, data);
    }

    const filteredResults = data.result.results.filter(m => m.type?.toLowerCase() !== "tv");

    if (!filteredResults.length) throw new Error("No movies found.");

    const movieList = filteredResults.map((m, i) => ({
      number: i + 1,
      id: m.subjectId,
      detailPath: m.detailPath,
      title: m.title,
      type: m.type,
      imdbRating: m.imdbRating,
      genre: m.genre,
      country: m.country,
      duration: m.duration,
      releaseDate: m.releaseDate,
      cover: m.cover
    }));

    let textList = "🔢 𝑅𝑒𝑝𝑙𝑦 𝐵𝑒𝑙𝑜𝑤 𝑁𝑢𝑚𝑏𝑒𝑟\n━━━━━━━━━━━━━━━━━\n\n";
    movieList.forEach(m => {
      textList += `🔸 *${m.number}. ${m.title}*\n`;
    });

    const sentMsg = await conn.sendMessage(from, {
      text: `*🔍 𝐌𝐎𝐕𝐈𝐄𝐏𝐑𝐎 𝑪𝑰𝑵𝑬𝑴𝑨 𝑺𝑬𝑨𝑹𝑪𝑯 🎥*\n\n${textList}\n💬 Reply with movie number to view details.\n\n> Powered by 𝙳𝙰𝚁𝙺-𝙺𝙽𝙸𝙶𝙷𝚃-𝚇𝙼𝙳`,
    }, { quoted: mek });

    const movieMap = new Map();

    const listener = async (update) => {
      const msg = update.messages?.[0];
      if (!msg?.message?.extendedTextMessage) return;

      const replyText = msg.message.extendedTextMessage.text.trim();
      const repliedId = msg.message.extendedTextMessage.contextInfo?.stanzaId;

      if (replyText.toLowerCase() === "done") {
        conn.ev.off("messages.upsert", listener);
        return conn.sendMessage(from, { text: "✅ Cancelled." }, { quoted: msg });
      }

      if (repliedId === sentMsg.key.id) {
        const num = parseInt(replyText);
        const selected = movieList.find(m => m.number === num);
        if (!selected) return conn.sendMessage(from, { text: "*Invalid movie number.*" }, { quoted: msg });

        await conn.sendMessage(from, { react: { text: "🎯", key: msg.key } });

        const detailUrl = `https://m-api-five.vercel.app/movie/moviebox/details?url=${selected.detailPath}`;
        const detailRes = await axios.get(detailUrl);
    
        const detailsData = detailRes.data?.result;
        const qualities = detailsData?.download_links?.qualities;

        if (!qualities?.length) return conn.sendMessage(from, { text: "*No download links available.*" }, { quoted: msg });

        const runtimeText = selected.duration && selected.duration > 0 ? `${Math.floor(selected.duration / 60)} min` : "N/A";

        let info = 
          `🎬 *Title:* ${selected.title || "N/A"}\n\n` +
          `🎞️ *Type:* ${selected.type || "N/A"}\n` +
          `⭐ *IMDb Rating:* ${selected.imdbRating || "N/A"}\n` +
          `🎭 *Genre:* ${selected.genre || "N/A"}\n` +
          `🌍 *Country:* ${selected.country || "N/A"}\n` +
          `🕐 *Duration:* ${runtimeText}\n` +
          `📅 *Release Date:* ${selected.releaseDate || "N/A"}\n\n` +
          `🎥 *𝑫𝒐𝒘𝒏𝒍𝒐𝒂𝒅 𝑳𝒊𝒏𝒌𝒔:* 📥\n\n` +
          `♦️ 0. *Watch Trailer*\n\n`;
        
        qualities.forEach((d, i) => {  
          const sizeMB = Number(d.size_mb) || 0;
          const formattedSize = sizeMB >= 1024 ? `${(sizeMB / 1024).toFixed(2)} GB` : `${sizeMB.toFixed(2)} MB`;
          
          info += `♦️ ${i + 1}. *${d.resolution}p* (${d.codec || 'mp4'}) — ${formattedSize}\n`;
        });
        info += "\n🔢 Reply with number to download.";

        const downloadMsg = await conn.sendMessage(from, {
          image: { url: selected.cover },
          caption: info
        }, { quoted: msg });

        movieMap.set(downloadMsg.key.id, { selected, qualities, detailsData });
      }

      else if (movieMap.has(repliedId)) {
        const { selected, qualities, detailsData } = movieMap.get(repliedId);
        const num = parseInt(replyText);

        if (num === 0) {
          await conn.sendMessage(from, { react: { text: "🎥", key: msg.key } });
          
          const trailerUrl = detailsData?.trailer?.url;

          if (!trailerUrl) return conn.sendMessage(from, { text: "*No trailer video available.*" }, { quoted: msg });

          return await conn.sendMessage(from, {
            video: { url: trailerUrl },
            caption: `🎬 *Trailer: ${selected.title}*\n\n> © Powered by 𝙳𝙰𝚁𝙺-𝙺𝙽𝙸𝙶𝙷𝚃-𝚇𝙼𝙳`
          }, { quoted: msg });
        }

        const chosen = qualities[num - 1];
        if (!chosen) return conn.sendMessage(from, { text: "*Invalid number.*" }, { quoted: msg });

        await conn.sendMessage(from, { react: { text: "📥", key: msg.key } });

        const sizeMB = Number(chosen.size_mb) || 0;
        const sizeGB = sizeMB / 1024;
        const formattedSize = sizeGB >= 1 ? `${sizeGB.toFixed(2)} GB` : `${sizeMB.toFixed(2)} MB`;
        
        if (sizeGB > 2) return conn.sendMessage(from, { text: `⚠️ Large file (${formattedSize})` }, { quoted: msg });

        const downloadUrl = chosen.dllink;

        await conn.sendMessage(from, {
          document: { url: downloadUrl },
          mimetype: "video/mp4",
          fileName: `${selected.title} - ${chosen.resolution}p.mp4`,
          caption: `🎬 *${selected.title}*\n🎥 *${chosen.resolution}p*\n\n> © Powered by 𝙳𝙰𝚁𝙺-𝙺𝙽𝙸𝙶𝙷𝚃-𝚇𝙼𝙳`
        }, { quoted: msg });
      }
    };

    conn.ev.on("messages.upsert", listener);

  } catch (err) {
    await conn.sendMessage(from, { text: `*Error:* ${err.message}` }, { quoted: mek });
  }
});

cmd({
  pattern: "cinesubztv",
  alias: ["cinetv"],
  react: "📺",
  filename: __filename
}, async (conn, mek, m, { from, q }) => {

  if (!q) {
    return await conn.sendMessage(from, {
      text: "*Use:* .cinesubztv <tvshow name>"
    }, { quoted: mek });
  }

  try {
    const cacheKey = `cinesubz_tv_${q.toLowerCase()}`;
    let data = movieCache.get(cacheKey);

    if (!data) {
      const url = `https://m-api-five.vercel.app/movie/cinesubz/search?text=${encodeURIComponent(q)}`;
      const res = await axios.get(url);
      data = res.data;

      if (!data.status || !data.result?.tvShows?.length) {
        return await conn.sendMessage(from, { 
          text: "*No TV Shows found for your query.*" 
        }, { quoted: mek });
      }

      movieCache.set(cacheKey, data);
    }

    const movieList = data.result.tvShows.map((item, index) => ({
      number: index + 1,
      title: item.title,
      link: item.link,
      image: item.image,
      imdb: item.imdb,
      type: item.type,
      quality: item.quality || "N/A"
    }));

    let textList = "🔢 *Reply Below Number*\n━━━━━━━━━━━━━━━\n\n";
    movieList.forEach((item) => {
      textList += `🔸 *${item.number}. ${item.title}*\n`;
    });
    textList += "\n💬 *Reply with TV show number to view details.*";

    const sentMsg = await conn.sendMessage(from, {
      text: `*🔍 𝐂𝐈𝐍𝐄𝐒𝐔𝐁𝐙 𝑻𝑽 𝑺𝑬𝑨𝑹𝑪𝑯 📺*\n\n${textList}\n\n> Powered by 𝙳𝙰𝚁𝙺-𝙺𝙽𝙸𝙶𝙷𝚃-𝚇𝙼𝙳`
    }, { quoted: mek });

    const movieMap = new Map();

    const listener = async (update) => {
      const msg = update.messages?.[0];
      if (!msg?.message?.extendedTextMessage) return;

      const replyText = msg.message.extendedTextMessage.text.trim();
      const repliedId = msg.message.extendedTextMessage.contextInfo?.stanzaId;

      if (replyText.toLowerCase() === "done") {
        conn.ev.off("messages.upsert", listener);
        return conn.sendMessage(from, { text: "✅ *Process Cancelled*" }, { quoted: msg });
      }

      if (repliedId === sentMsg.key.id) {
        const num = parseInt(replyText);
        const selected = movieList.find(m => m.number === num);
        if (!selected) {
          return conn.sendMessage(from, { text: "*Invalid TV show number.*" }, { quoted: msg });
        }

        await conn.sendMessage(from, { react: { text: "🎯", key: msg.key } });

        const tvUrl = `https://m-api-five.vercel.app/tvshows/cinesubz/details?url=${encodeURIComponent(selected.link)}`;
        const tvRes = await axios.get(tvUrl);
        const tvData = tvRes.data?.result;

        const seasons = tvData?.seasons || [];
        if (!seasons.length) {
          return conn.sendMessage(from, { text: "*No seasons available for this TV show.*" }, { quoted: msg });
        }

        let tvInfo = 
          `🎬 *Title:* *${tvData.maintitle}*\n\n` +
          `📅 *Date:* ${tvData.date}\n` +
          `📂 *Type:* ${selected.type}\n` +
          `🎥 *Quality:* WEBRip\n` +
          `⭐ *Rating:* ${selected.imdb}\n\n` +
          `📁 *Seasons:* 🔻\n\n`;

        seasons.forEach((s, index) => {
          tvInfo += `🔷 ${index + 1}. *${s.seasontitle}* (${s.episodes.length} Episodes)\n`;
        });
        tvInfo += "\n🔢 *Reply with season number.*";

        const cleanImage = (tvData.image || selected.image || "").trim();

        const seasonMsg = await conn.sendMessage(from, {
          image: cleanImage ? { url: cleanImage } : undefined,
          caption: tvInfo
        }, { quoted: msg });

        movieMap.set(seasonMsg.key.id, { step: "SEASON", selected, tvData, seasons });
      }

      else if (movieMap.has(repliedId)) {
        const sessionData = movieMap.get(repliedId);
        const num = parseInt(replyText);

        if (sessionData.step === "SEASON") {
          const chosenSeason = sessionData.seasons[num - 1];
          if (!chosenSeason) {
            return conn.sendMessage(from, { text: "*Invalid season number.*" }, { quoted: msg });
          }

          const tvData = sessionData.tvData;

          let epInfo = 
            `🎬 *Title:* *${tvData?.maintitle}*\n\n` +
            `📅 *Date:* ${tvData?.date}\n\n` +
            `📺 *${chosenSeason.seasontitle} Episodes:* 🔻\n\n`;

          chosenSeason.episodes.forEach((ep) => {
            epInfo += `🔹 *${ep.epinum}. ${ep.title}* (${ep.date})\n`;
          });
          epInfo += "\n🔢 *Reply with episode number.*";

          const cleanImage = (tvData?.image || "").trim();

          const epMsg = await conn.sendMessage(from, {
            image: cleanImage ? { url: cleanImage } : undefined,
            caption: epInfo
          }, { quoted: msg });

          movieMap.set(epMsg.key.id, { step: "EPISODE", selected: sessionData.selected, tvData: sessionData.tvData, episodes: chosenSeason.episodes });
        }

        else if (sessionData.step === "EPISODE") {
          const chosenEp = sessionData.episodes.find(e => parseInt(e.epinum) === num);
          if (!chosenEp) {
            return conn.sendMessage(from, { text: "*Invalid episode number.*" }, { quoted: msg });
          }

          await conn.sendMessage(from, { react: { text: "🎯", key: msg.key } });

          const epUrl = `https://m-api-five.vercel.app/episodes/cinesubz/details?url=${encodeURIComponent(chosenEp.link)}`;
          const epRes = await axios.get(epUrl);
          const epData = epRes.data?.result;

          const dllinks = epData?.dllinks || [];
          if (!dllinks.length) {
            return conn.sendMessage(from, { text: "*No download links available.*" }, { quoted: msg });
          }

          let dlInfo = 
            `🎬 *Title:* *${epData.title}*\n\n` +
            `📌 *Episode:* ${chosenEp.title} (EpiNum ${chosenEp.epinum})\n` +
            `📅 *Date:* ${epData.date || chosenEp.date}\n\n` +
            `🎥 *𝑫𝒐𝒘𝒏𝒍𝒐𝒂𝒅 𝑳𝒊𝒏𝒌𝒔:* 📥\n\n`;

          dllinks.forEach((d, index) => {
            dlInfo += `♦️ ${index + 1}. *${d.quality}* — ${d.size} (${d.language || "N/A"})\n`;
          });
          dlInfo += "\n🔢 *Reply with quality number to download.*";

          const cleanImage = (epData.image || sessionData.tvData?.image || "").trim();

          const downloadMsg = await conn.sendMessage(from, {
            image: cleanImage ? { url: cleanImage } : undefined,
            caption: dlInfo
          }, { quoted: msg });

          movieMap.set(downloadMsg.key.id, { step: "DOWNLOAD", downloads: dllinks, maintitle: epData.title, episodetitle: chosenEp.title });
        }

        else if (sessionData.step === "DOWNLOAD") {
          const { downloads, maintitle, episodetitle } = sessionData;
          const chosen = downloads[num - 1];
          if (!chosen) {
            return conn.sendMessage(from, { text: "*Invalid quality number.*" }, { quoted: msg });
          }

          await conn.sendMessage(from, { react: { text: "📥", key: msg.key } });

          let finalDownloadUrl = chosen.dllink;

          if (chosen.dllink.includes("drive.csplayer2.space")) {
            try {
              const downloadApiUrl = `https://m-api-five.vercel.app/movie/cinesubz/download?url=${encodeURIComponent(chosen.dllink)}`;
              const downloadRes = await axios.get(downloadApiUrl);
              const downloadData = downloadRes.data?.result;

              if (downloadData && downloadData.downloadUrls?.length) {
                const validUrls = downloadData.downloadUrls
                  .map(d => d.url)
                  .filter(u => u && !u.includes("telegram.me") && !u.includes("t.me"));

                if (validUrls.length) {
                  finalDownloadUrl = validUrls[0];
                }
              }
            } catch (err) {
              console.log("Cinesubz TV download fetch error:", err.message);
            }
          }

          const size = chosen.size.toLowerCase();
          const sizeGB = size.includes("gb") ? parseFloat(size) : parseFloat(size) / 1024;

          if (sizeGB > 2) {
            return conn.sendMessage(from, { text: `⚠️ *Large File (${chosen.size})*` }, { quoted: msg });
          }

          await conn.sendMessage(from, {
            document: { url: finalDownloadUrl },
            mimetype: "video/mp4",
            fileName: `${maintitle} - ${episodetitle} - ${chosen.quality}.mp4`,
            caption: `🎬 *${maintitle}*\n📺 *${episodetitle}*\n🎥 *${chosen.quality}*\n\n> Powered by 𝙳𝙰𝚁𝙺-𝙺𝙽𝙸𝙶𝙷𝚃-𝚇𝙼𝙳`
          }, { quoted: msg });
        }
      }
    };

    conn.ev.on("messages.upsert", listener);

  } catch (err) {
    await conn.sendMessage(from, { text: `*Error:* ${err.message}` }, { quoted: mek }); 
  }
});

cmd({
  pattern: "cinemxtv",
  alias: ["cmxseries", "cmxtv"],
  react: "📺",
  filename: __filename
}, async (conn, mek, m, { from, q }) => {

  if (!q) {
    return await conn.sendMessage(from, {
      text: "*Use:* .cinemxtv <tvshow name>"
    }, { quoted: mek });
  }

  try {
    const cacheKey = `cinemx_tv_${q.toLowerCase()}`;
    let movieList = movieCache.get(cacheKey);

    if (!movieList) {
      const url = `https://m-api-five.vercel.app/movie/cinemx/search?text=${encodeURIComponent(q)}`;
      const res = await axios.get(url);
      const data = res.data;

      if (!data.status || !data.result?.length) {
        return await conn.sendMessage(from, {
          text: "*No TV Shows found for your query.*"
        }, { quoted: mek });
      }

      const filteredSeries = data.result.filter(
        item => (item.type || "").toLowerCase() === "series" || (item.link || "").includes("/series/")
      );

      if (!filteredSeries.length) {
        return await conn.sendMessage(from, {
          text: "*No TV Shows found for your query.*"
        }, { quoted: mek });
      }

      movieList = filteredSeries.map((item, index) => ({
        number: index + 1,
        title: item.title,
        sinhalatitle: item.sinhalatitle,
        link: item.link,
        image: item.image,
        imdb: item.imdb,
        type: item.typ,
        year: item.year,
        genres: item.genres || []
      }));

      movieCache.set(cacheKey, movieList);
    }

    let textList = "🔢 *Reply Below Number*\n━━━━━━━━━━━━━━━\n\n";
    movieList.forEach((item) => {
      textList += `🔸 *${item.number}. ${item.title} (${item.sinhalatitle})*\n`;
    });
    textList += "\n💬 *Reply with TV show number to view details.*";

    const sentMsg = await conn.sendMessage(from, {
      text: `*🔍 𝑪𝑰𝑵𝑬𝑴𝑿 𝑻𝑽 𝑺𝑬𝑹𝑰𝑬𝑺 𝑺𝑬𝑨𝑹𝑪𝑯 📺*\n\n${textList}\n\n> Powered by 𝙳𝙰𝚁𝙺-𝙺𝙽𝙸𝙶𝙷𝚃-𝚇𝙼𝙳`
    }, { quoted: mek });

    const movieMap = new Map();

    const listener = async (update) => {
      const msg = update.messages?.[0];
      if (!msg?.message?.extendedTextMessage) return;

      const replyText = msg.message.extendedTextMessage.text.trim();
      const repliedId = msg.message.extendedTextMessage.contextInfo?.stanzaId;

      if (replyText.toLowerCase() === "done") {
        conn.ev.off("messages.upsert", listener);
        return conn.sendMessage(from, { text: "✅ *Process Cancelled*" }, { quoted: msg });
      }

      if (repliedId === sentMsg.key.id) {
        const num = parseInt(replyText);
        const selected = movieList.find(m => m.number === num);
        if (!selected) {
          return conn.sendMessage(from, { text: "*Invalid TV show number.*" }, { quoted: msg });
        }

        await conn.sendMessage(from, { react: { text: "🎯", key: msg.key } });

        const tvUrl = `https://m-api-five.vercel.app/tvshows/cinemx/details?url=${encodeURIComponent(selected.link)}`;
        const tvRes = await axios.get(tvUrl);
        const tvData = tvRes.data?.result;

        const seasons = tvData?.seasons || [];
        if (!seasons.length) {
          return conn.sendMessage(from, { text: "*No seasons available for this TV show.*" }, { quoted: msg });
        }

        let tvInfo =
          `🎬 *Title:* *${tvData.title || selected.title}*\n\n` 
          `⭐ *Rating:* ${tvData.rating}\n` +
          `🗓️ *Year:* ${selected.year}\n` +
          `📂 *Type:* ${selected.type}\n` +
          `⏱️ *Duration:* ${tvData.duration}\n` +
          `🎭 *Genres:* ${(tvData?.genres || []).join(", ")}\n` +
          `👤 *Directors:* ${(tvData?.directors || []).join(", ")}\n` +
          `🆕 *Latest Episode:* ${tvData?.latestEpisode?.label}\n` +
          `🎞️ *Total Episodes:* ${tvData?.totalEpisodes}\n\n` +
          `📁 *Seasons:* 🔻\n\n`;

        seasons.forEach((s, index) => {
          const epCount = s.totalEpisodes || (s.episodes || []).length;
          tvInfo += `🔷 ${index + 1}. *${s.title || `Season ${s.season || index + 1}`}* (${epCount} Episodes)\n`;
        });
        tvInfo += "\n🔢 *Reply with season number.*";

        const cleanImage = tvData.image || tvData.poster || selected.image;

        const seasonMsg = await conn.sendMessage(from, {
          image: { url: cleanImage },
          caption: tvInfo
        }, { quoted: msg });

        movieMap.set(seasonMsg.key.id, { step: "SEASON", selected, tvData, seasons });
      }

      else if (movieMap.has(repliedId)) {
        const sessionData = movieMap.get(repliedId);
        const num = parseInt(replyText);

        if (sessionData.step === "SEASON") {
          const chosenSeason = sessionData.seasons[num - 1];
          if (!chosenSeason) {
            return conn.sendMessage(from, { text: "*Invalid season number.*" }, { quoted: msg });
          }

          const tvData = sessionData.tvData;
          const episodes = (chosenSeason.episodes || []).map((ep, idx) => ({
            epinum: idx + 1,
            code: ep.code || `S${String(chosenSeason.season || num).padStart(2, "0")} • EP${String(idx + 1).padStart(2, "0")}`,
            title: ep.name || ep.title || `Episode ${idx + 1}`,
            language: ep.language,
            poster: ep.poster,
            link: ep.url || ep.link
          }));

          if (!episodes.length) {
            return conn.sendMessage(from, { text: "*No episodes found in this season.*" }, { quoted: msg });
          }

          let epInfo =
            `🎬 *Title:* *${tvData?.title}*\n` +
            `⭐ *Rating:* ${tvData.rating}\n` +
            `🗓️ *Year:* ${selected.year}\n` +
            `📂 *Type:* ${selected.type}\n` +
            `⏱️ *Duration:* ${tvData.duration}\n` +
            `🎭 *Genres:* ${(tvData?.genres || []).join(", ")}\n` +
            `👤 *Directors:* ${(tvData?.directors || []).join(", ")}\n` +
            `🎞️ *Total Episodes:* ${chosenSeason.totalEpisodes || episodes.length}\n\n` +
            `📺 *${chosenSeason.title || `Season ${chosenSeason.season || num}`} Episodes:* 🔻\n\n`;

          episodes.forEach((ep) => {
            epInfo += `🔹 *${ep.epinum}. ${ep.code}* — ${ep.title} [${ep.language}]\n`;
          });
          epInfo += "\n🔢 *Reply with episode number.*";

          const cleanImage = tvData.image || tvData.poster;

          const epMsg = await conn.sendMessage(from, {
            image: { url: cleanImage },
            caption: epInfo
          }, { quoted: msg });

          movieMap.set(epMsg.key.id, { step: "EPISODE", selected: sessionData.selected, tvData: sessionData.tvData, episodes });
        }

        else if (sessionData.step === "EPISODE") {
          const chosenEp = sessionData.episodes.find(e => parseInt(e.epinum) === num);
          if (!chosenEp) {
            return conn.sendMessage(from, { text: "*Invalid episode number.*" }, { quoted: msg });
          }

          await conn.sendMessage(from, { react: { text: "🎯", key: msg.key } });

          const epUrl = `https://m-api-five.vercel.app/episodes/cinemx/details?url=${encodeURIComponent(chosenEp.link)}`;
          const epRes = await axios.get(epUrl);
          const epData = epRes.data?.result;

          const dllinks = (epData?.dllinks || []).filter(
            d => d.dllink && !d.dllink.includes("t.me") && !d.vip
          );
          if (!dllinks.length) {
            return conn.sendMessage(from, { text: "*No download links available.*" }, { quoted: msg });
          }

          let dlInfo =
            `🎬 *Title:* *${epData.title}*\n\n` +
            `📌 *Episode:* ${chosenEp.code} — ${chosenEp.title}\n` +
            `🌐 *Language:* ${chosenEp.language}\n` +
            `📅 *Date:* ${epData.date}\n\n` +
            `🎥 *𝑫𝒐𝒘𝒏𝒍𝒐𝒂𝒅 𝑳𝒊𝒏𝒌𝒔:* 📥\n\n`;

          dllinks.forEach((d, index) => {
            dlInfo += `♦️ ${index + 1}. *${d.quality}* — ${d.size || "N/A"} | ${d.server || "N/A"} (${d.language || "N/A"})\n`;
          });
          dlInfo += "\n🔢 *Reply with quality number to download.*";

          const cleanImage = sessionData.tvData?.image || sessionData.selected?.image;

          const downloadMsg = await conn.sendMessage(from, {
            image: { url: cleanImage },
            caption: dlInfo
          }, { quoted: msg });

          movieMap.set(downloadMsg.key.id, {
            step: "DOWNLOAD",
            downloads: dllinks,
            maintitle: epData.maintitle || epData.title,
            episodetitle: `${chosenEp.code} - ${chosenEp.title}`
          });
        }

        else if (sessionData.step === "DOWNLOAD") {
          const { downloads, maintitle, episodetitle } = sessionData;
          const chosen = downloads[num - 1];
          if (!chosen) {
            return conn.sendMessage(from, { text: "*Invalid quality number.*" }, { quoted: msg });
          }

          await conn.sendMessage(from, { react: { text: "📥", key: msg.key } });

          const finalDownloadUrl = chosen.dllink;

          const size = (chosen.size || "").toLowerCase();
          if (size) {
            const sizeGB = size.includes("gb") ? parseFloat(size) : parseFloat(size) / 1024;
            if (sizeGB > 2) {
              return conn.sendMessage(from, { text: `⚠️ *Large File (${chosen.size})*` }, { quoted: msg });
            }
          }

          const fileName = chosen.fileName || `${maintitle} - ${episodetitle} - ${chosen.quality}.mp4`;

          await conn.sendMessage(from, {
            document: { url: finalDownloadUrl },
            mimetype: "video/mp4",
            fileName,
            caption: `🎬 *${maintitle}*\n📺 *${episodetitle}*\n🎥 *${chosen.quality}*\n\n> Powered by 𝙳𝙰𝚁𝙺-𝙺𝙽𝙸𝙶𝙷𝚃-𝚇𝙼𝙳`
          }, { quoted: msg });
        }
      }
    };

    conn.ev.on("messages.upsert", listener);

  } catch (err) {
    await conn.sendMessage(from, { text: `*Error:* ${err.message}` }, { quoted: mek });
  }
});

cmd({
  pattern: "cinesubz",
  alias: ["cine"],
  react: "🎬",
  filename: __filename
}, async (conn, mek, m, { from, q }) => {

  if (!q) {
    return await conn.sendMessage(from, {
      text: "Use: .cinesubz <movie name>"
    }, { quoted: mek });
  }

  try {
    const cacheKey = `cinesubz_${q.toLowerCase()}`;
    let data = movieCache.get(cacheKey);

    if (!data) {
      const url = `https://m-api-five.vercel.app/movie/cinesubz/search?text=${encodeURIComponent(q)}`;
      const res = await axios.get(url);
      data = res.data;

      if (!data.status || !data.result?.movies?.length) {
        throw new Error("No results found for your query.");
      }

      movieCache.set(cacheKey, data);
    }
    
    const movieList = data.result.movies.map((m, i) => ({
      number: i + 1,
      title: m.title,
      type: m.type,
      link: m.link,
      image: m.image,
      quality: m.quality,
      imdb: m.imdb
    }));

    let textList = "🔢 𝑅𝑒𝑝𝑙𝑦 𝐵𝑒𝑙𝑜ｗ 𝑁𝑢𝑚𝑏𝑒𝑟\n━━━━━━━━━━━━━━━━━\n\n";
    movieList.forEach((m) => {
      textList += `🔸 *${m.number}. ${m.title}*\n`;
    });
    textList += "\n💬 *Reply with movie number to view details.*";

    const sentMsg = await conn.sendMessage(from, {
      text: `*🔍 𝑪𝑰𝑵𝑬𝑺𝑼𝐁𝐙 𝑪𝑰𝑵𝑬𝑴𝑨 𝑺𝑬𝑨𝑹𝑪𝑯 🎥*\n\n${textList}\n\n> Powered by 𝙳𝙰𝚁𝙺-𝙺𝙽𝙸𝙶𝙷𝚃-𝚇𝙼𝙳`
    }, { quoted: mek });

    const movieMap = new Map();

    const listener = async (update) => {
      const msg = update.messages?.[0];
      if (!msg?.message?.extendedTextMessage) return;

      const replyText = msg.message.extendedTextMessage.text.trim();
      const repliedId = msg.message.extendedTextMessage.contextInfo?.stanzaId;

      if (replyText.toLowerCase() === "done") {
        conn.ev.off("messages.upsert", listener);
        return conn.sendMessage(from, { text: "✅ *Cancelled.*" }, { quoted: msg });
      }

      if (repliedId === sentMsg.key.id) {
        const num = parseInt(replyText);
        const selected = movieList.find(m => m.number === num);
        if (!selected) {
          return conn.sendMessage(from, { text: "*Invalid Movie Number.*" }, { quoted: msg });
        }

        await conn.sendMessage(from, { react: { text: "🎯", key: msg.key } });

        const movieUrl = `https://m-api-five.vercel.app/movie/cinesubz/details?url=${encodeURIComponent(selected.link)}`;
        const movieRes = await axios.get(movieUrl);
        const movie = movieRes.data.result;
        
        const dllinks = movie?.dllinks || [];

        if (!dllinks.length) {
          return conn.sendMessage(from, { text: "*No download links available.*" }, { quoted: msg });
        }

        let info =
          `🎬 *${movie.maintitle}*\n\n` +
          `📂 *Type:* ${selected.type}\n` +
          `📅 *Date:* ${movie.date}\n` +
          `🎥 *Quality:* ${selected.quality}\n` +
          `⭐ *Rating:* ${selected.imdb}\n\n` +
          `🎥 *𝑫𝒐𝒘𝒏𝒍𝒐𝒂𝒅 𝑳𝒊𝒏𝒌𝒔:* 📥\n\n`;

        dllinks.forEach((d, i) => {
          info += `♦️ ${i + 1}. *${d.quality}* — ${d.size} (${d.language})\n`;
        });
        info += "\n🔢 *Reply with number to download.*";

        const cleanImage = (movie.image || selected.image || "").trim();

        const downloadMsg = await conn.sendMessage(from, {
          image: { url: cleanImage },
          caption: info
        }, { quoted: msg });
        
        movieMap.set(downloadMsg.key.id, { selected, downloads: dllinks });
      }

      else if (movieMap.has(repliedId)) {
        const { selected, downloads } = movieMap.get(repliedId);
        const num = parseInt(replyText);
        const chosen = downloads[num - 1];
        if (!chosen) {
          return conn.sendMessage(from, { text: "*Invalid number.*" }, { quoted: msg });
        }

        await conn.sendMessage(from, { react: { text: "📥", key: msg.key } });

        let finalDownloadUrl = chosen.dllink;

        if (chosen.dllink.includes("drive.csplayer2.space")) {
          try {
            const downloadApiUrl = `https://m-api-five.vercel.app/movie/cinesubz/download?url=${encodeURIComponent(chosen.dllink)}`;
            const downloadRes = await axios.get(downloadApiUrl);
            const downloadData = downloadRes.data?.result;

            if (!downloadData || !downloadData.downloadUrls?.length) {
              return conn.sendMessage(from, { text: "*Failed to fetch download links.*" }, { quoted: msg });
            }

            const validUrls = downloadData.downloadUrls
              .map(d => d.url)
              .filter(u => u && !u.includes("telegram.me") && !u.includes("t.me"));

            if (!validUrls.length) {
              return conn.sendMessage(from, { text: "*No valid download links available.*" }, { quoted: msg });
            }

            finalDownloadUrl = validUrls[0];
          } catch (err) {
            console.log("Cinesubz download link fetch error:", err.message);
          }
        }

        const size = chosen.size.toLowerCase();
        const sizeGB = size.includes("gb") ? parseFloat(size) : parseFloat(size) / 1024;

        if (sizeGB > 2) {
          return conn.sendMessage(from, { text: `⚠️ *Large File (${chosen.size})*` }, { quoted: msg });
        }

        await conn.sendMessage(from, {
          document: { url: finalDownloadUrl },
          mimetype: "video/mp4",
          fileName: `${selected.title} - ${chosen.quality}.mp4`,
          caption: `🎬 *${selected.title}*\n🎥 *${chosen.quality}*\n\n> Powered by 𝙳𝙰𝚁𝙺-𝙺𝙽𝙸𝙶𝙷𝚃-𝚇𝙼𝙳`
        }, { quoted: msg });
      }
    };

    conn.ev.on("messages.upsert", listener);

  } catch (err) {
    await conn.sendMessage(from, { text: `*Error:* ${err.message}` }, { quoted: mek });
  }
});

cmd({
  pattern: "sinhalasub",
  alias: ["ssub"],
  react: "🎬",
  filename: __filename
}, async (conn, mek, m, { from, q }) => {

  if (!q) {
    return await conn.sendMessage(from, {
      text: "Use: .sinhalasub <movie name>"
    }, { quoted: mek });
  }

  try {
    const cacheKey = `sinhalasub_${q.toLowerCase()}`;
    let data = movieCache.get(cacheKey);

    if (!data) {
      const url = `https://m-api-five.vercel.app/movie/sinhalasub/search?text=${encodeURIComponent(q)}`;
      const res = await axios.get(url);
      data = res.data;

      if (!data.status || !data.result?.length) {
        throw new Error("No results found for your query.");
      }

      movieCache.set(cacheKey, data);
    }
    
    const movieList = data.result.map((m, i) => ({
      number: i + 1,
      title: m.title,
      link: m.link,
      image: m.image,
      type: m.type,
      quality: m.quality,
      qty: m.qty
    }));

    let textList = "🔢 𝑅𝑒𝑝𝑙𝑦 𝐵𝑒𝑙𝑜ｗ 𝑁𝑢𝑚𝑏𝑒𝑟\n━━━━━━━━━━━━━━━━━\n\n";
    movieList.forEach((m) => {
      textList += `🔸 *${m.number}. ${m.title}*\n`;
    });
    textList += "\n💬 *Reply with movie number to view details.*";

    const sentMsg = await conn.sendMessage(from, {
      text: `*🔍 𝑺𝑰𝑵𝑯𝑨𝑳𝑨𝑺𝑼𝑩 𝑪𝑰𝑵𝑬𝑴𝑨 𝑺𝑬𝑨𝑹𝑪𝑯 🎥*\n\n${textList}\n\n> Powered by 𝙳𝙰𝚁𝙺-𝙺𝙽𝙸𝙶𝙷𝚃-𝚇𝙼𝙳`
    }, { quoted: mek });

    const movieMap = new Map();

    const listener = async (update) => {
      const msg = update.messages?.[0];
      if (!msg?.message?.extendedTextMessage) return;

      const replyText = msg.message.extendedTextMessage.text.trim();
      const repliedId = msg.message.extendedTextMessage.contextInfo?.stanzaId;

      if (replyText.toLowerCase() === "done") {
        conn.ev.off("messages.upsert", listener);
        return conn.sendMessage(from, { text: "✅ *Cancelled.*" }, { quoted: msg });
      }

      if (repliedId === sentMsg.key.id) {
        const num = parseInt(replyText);
        const selected = movieList.find(m => m.number === num);
        if (!selected) {
          return conn.sendMessage(from, { text: "*Invalid Movie Number.*" }, { quoted: msg });
        }

        await conn.sendMessage(from, { react: { text: "🎯", key: msg.key } });

        const movieUrl = `https://m-api-five.vercel.app/movie/sinhalasub/details?url=${encodeURIComponent(selected.link)}`;
        const movieRes = await axios.get(movieUrl);
        const movie = movieRes.data.result;
        
        const dllinks = movie?.dllinks || [];

        if (!dllinks.length) {
          return conn.sendMessage(from, { text: "*No download links available.*" }, { quoted: msg });
        }

        let info =
          `🎬 *${movie.title}*\n\n` +
          `📅 *Date:* ${movie.date}\n` +
          `📂 *Type:* ${selected.type}\n` +
          `⭐ *Quality:* ${selected.quality}\n` +
          `📦 *Resolution:* ${selected.qty}\n\n` +
          `🎥 *𝑫𝒐𝒘𝒏𝒍𝒐𝒂𝒅 𝑳𝒊𝒏𝒌𝒔:* 📥\n\n`;

        dllinks.forEach((d, i) => {
          info += `♦️ ${i + 1}. *${d.quality}* — ${d.size} (${d.server})\n`;
        });
        info += "\n🔢 *Reply with number to download.*";

        const movieImage = movie.image || selected.image;

        const downloadMsg = await conn.sendMessage(from, {
          image: { url: movieImage },
          caption: info
        }, { quoted: msg });
        
        movieMap.set(downloadMsg.key.id, { selected, downloads: dllinks });
      }

      else if (movieMap.has(repliedId)) {
        const { selected, downloads } = movieMap.get(repliedId);
        const num = parseInt(replyText);
        const chosen = downloads[num - 1];
        if (!chosen) {
          return conn.sendMessage(from, { text: "*Invalid number.*" }, { quoted: msg });
        }

        await conn.sendMessage(from, { react: { text: "📥", key: msg.key } });

        let finalDownloadUrl = chosen.dllink;

        if (finalDownloadUrl.includes("pixeldrain.com/u/")) {
          const fileId = finalDownloadUrl.split("/u/")[1];
          if (fileId) {
            finalDownloadUrl = `https://pixeldrain.com/api/file/${fileId}?download`;
          }
        }

        const size = chosen.size.toLowerCase();
        const sizeGB = size.includes("gb") ? parseFloat(size) : parseFloat(size) / 1024;

        if (sizeGB > 2) {
          return conn.sendMessage(from, { text: `⚠️ *Large File (${chosen.size})*` }, { quoted: msg });
        }

        await conn.sendMessage(from, {
          document: { url: finalDownloadUrl },
          mimetype: "video/mp4",
          fileName: `${selected.title} - ${chosen.quality}.mp4`,
          caption: `🎬 *${selected.title}*\n🎥 *${chosen.quality}*\n\n> Powered by 𝙳𝙰𝚁𝙺-𝙺𝙽𝙸𝙶𝙷𝚃-𝚇𝙼𝙳`
        }, { quoted: msg });
      }
    };

    conn.ev.on("messages.upsert", listener);

  } catch (err) {
    await conn.sendMessage(from, { text: `*Error:* ${err.message}` }, { quoted: mek });
  }
});

cmd({
  pattern: "chithrapata",
  alias: ["chithra"],
  react: "🎬",
  filename: __filename
}, async (conn, mek, m, { from, q }) => {

  if (!q) {
    return await conn.sendMessage(from, {
      text: "Use: .chithrapata <movie name>"
    }, { quoted: mek });
  }

  try {
    const cacheKey = `chithrapata_${q.toLowerCase()}`;
    let data = movieCache.get(cacheKey);

    if (!data) {
      const url = `https://m-api-five.vercel.app/movie/chithrapata/search?text=${encodeURIComponent(q)}`;
      const res = await axios.get(url);
      data = res.data;

      if (!data.status || !data.result?.length) {
        throw new Error("No results found for your query.");
      }

      movieCache.set(cacheKey, data);
    }
    
    const movieList = data.result.map((m, i) => ({
      number: i + 1,
      title: m.title,
      link: m.link,
      image: m.image,
      type: m.type,
      quality: m.quality
    }));

    let textList = "🔢 𝑅𝑒𝑝𝑙𝑦 𝐵𝑒𝑙𝑜ｗ 𝑁𝑢𝑚𝑏𝑒𝑟\n━━━━━━━━━━━━━━━━━\n\n";
    movieList.forEach((m) => {
      textList += `🔸 *${m.number}. ${m.title}*\n`;
    });
    textList += "\n💬 *Reply with movie number to view details.*";

    const sentMsg = await conn.sendMessage(from, {
      text: `*🔍 𝑪𝑯𝑰𝑻𝑯𝑹𝑨𝑷𝑨𝑻𝑨 𝑪𝑰𝑵𝑬𝑴𝑨 𝑺𝑬𝑨𝑹𝑪𝑯 🎥*\n\n${textList}\n\n> Powered by 𝙳𝙰𝚁𝙺-𝙺𝙽𝙸𝙶𝙷𝚃-𝚇𝙼𝙳`
    }, { quoted: mek });

    const movieMap = new Map();

    const listener = async (update) => {
      const msg = update.messages?.[0];
      if (!msg?.message?.extendedTextMessage) return;

      const replyText = msg.message.extendedTextMessage.text.trim();
      const repliedId = msg.message.extendedTextMessage.contextInfo?.stanzaId;

      if (replyText.toLowerCase() === "done") {
        conn.ev.off("messages.upsert", listener);
        return conn.sendMessage(from, { text: "✅ *Cancelled.*" }, { quoted: msg });
      }

      if (repliedId === sentMsg.key.id) {
        const num = parseInt(replyText);
        const selected = movieList.find(m => m.number === num);
        if (!selected) {
          return conn.sendMessage(from, { text: "*Invalid Movie Number.*" }, { quoted: msg });
        }

        await conn.sendMessage(from, { react: { text: "🎯", key: msg.key } });

        const movieUrl = `https://m-api-five.vercel.app/movie/chithrapata/details?url=${encodeURIComponent(selected.link)}`;
        const movieRes = await axios.get(movieUrl);
        const movie = movieRes.data.result;

        const dllinks = movie?.dllinks?.filter(d => d.dllink && !d.dllink.includes("t.me")) || [];
        
        if (!dllinks.length) {
          return conn.sendMessage(from, { text: "*No download links available.*" }, { quoted: msg });
        }

        let info =
          `🎬 *${movie.title}*\n\n` +
          `📅 *Date:* ${movie.date}\n` +
          `📂 *Type:* ${selected.type}\n` +
          `⭐ *Quality:* ${selected.quality}\n\n` +
          `🎥 *𝑫𝒐𝒘𝒏𝒍𝒐𝒂𝒅 𝑳𝒊𝒏𝒌𝒔:* 📥\n\n`;

        dllinks.forEach((d, i) => {
          info += `♦️ ${i + 1}. *${d.quality}* — ${d.size} (${d.option})\n`;
        });
        info += "\n🔢 *Reply with number to download.*";

        const movieImage = movie.image || selected.image;

        const downloadMsg = await conn.sendMessage(from, {
          image: { url: movieImage },
          caption: info
        }, { quoted: msg });
        
        movieMap.set(downloadMsg.key.id, { selected, downloads: dllinks });
      }

      else if (movieMap.has(repliedId)) {
        const { selected, downloads } = movieMap.get(repliedId);
        const num = parseInt(replyText);
        const chosen = downloads[num - 1];
        if (!chosen) {
          return conn.sendMessage(from, { text: "*Invalid number.*" }, { quoted: msg });
        }

        await conn.sendMessage(from, { react: { text: "📥", key: msg.key } });

        const size = chosen.size.toLowerCase();
        const sizeGB = size.includes("gb") ? parseFloat(size) : parseFloat(size) / 1024;

        if (sizeGB > 2) {
          return conn.sendMessage(from, { text: `⚠️ *Large File (${chosen.size})*` }, { quoted: msg });
        }

        await conn.sendMessage(from, {
          document: { url: chosen.dllink },
          mimetype: "video/mp4",
          fileName: `${selected.title} - ${chosen.quality}.mp4`,
          caption: `🎬 *${selected.title}*\n🎥 *${chosen.quality}*\n\n> Powered by 𝙳𝙰𝚁𝙺-𝙺𝙽𝙸𝙶𝙷𝚃-𝚇𝙼𝙳`
        }, { quoted: msg });
      }
    };

    conn.ev.on("messages.upsert", listener);

  } catch (err) {
    await conn.sendMessage(from, { text: `*Error:* ${err.message}` }, { quoted: mek });
  }
});

cmd({
  pattern: "cinemx",
  alias: ["cmx"],
  react: "🎬",
  filename: __filename
}, async (conn, mek, m, { from, q }) => {

  if (!q) {
    return await conn.sendMessage(from, {
      text: "Use: .cinemx <movie name>"
    }, { quoted: mek });
  }

  try {
    const cacheKey = `cinemx_${q.toLowerCase()}`;
    let data = movieCache.get(cacheKey);

    if (!data) {
      const url = `https://m-api-five.vercel.app/movie/cinemx/search?text=${encodeURIComponent(q)}`;
      const res = await axios.get(url);
      data = res.data;

      if (!data.status || !data.result?.length) {
        throw new Error("No results found for your query.");
      }

      movieCache.set(cacheKey, data);
    }

    const movieList = data.result.map((m, i) => ({
      number: i + 1,
      title: m.title,
      sinhalatitle: m.sinhalatitle,
      link: m.link,
      image: m.image,
      type: m.type,
      imdb: m.imdb,
      year: m.year,
      genres: m.genres
    }));

    let textList = "🔢 𝑅𝑒𝑝𝑙𝑦 𝐵𝑒𝑙𝑜ｗ 𝑁𝑢𝑚𝑏𝑒𝑟\n━━━━━━━━━━━━━━━━━\n\n";
    movieList.forEach((m) => {
      textList += `🔸 *${m.number}. ${item.title} (${item.sinhalatitle})*\n`;
    });
    textList += "\n💬 *Reply with movie number to view details.*";

    const sentMsg = await conn.sendMessage(from, {
      text: `*🔍 𝑪𝑰𝑵𝑬𝑴𝑿 𝑪𝑰𝑵𝑬𝑴𝑨 𝑺𝑬𝑨𝑹𝑪𝑯 🎥*\n\n${textList}\n\n> Powered by 𝙳𝙰𝚁𝙺-𝙺𝙽𝙸𝙶𝙷𝚃-𝚇𝙼𝙳`
    }, { quoted: mek });

    const movieMap = new Map();

    const listener = async (update) => {
      const msg = update.messages?.[0];
      if (!msg?.message?.extendedTextMessage) return;

      const replyText = msg.message.extendedTextMessage.text.trim();
      const repliedId = msg.message.extendedTextMessage.contextInfo?.stanzaId;

      if (replyText.toLowerCase() === "done") {
        conn.ev.off("messages.upsert", listener);
        return conn.sendMessage(from, { text: "✅ *Cancelled.*" }, { quoted: msg });
      }

      try {
        if (repliedId === sentMsg.key.id) {
          const num = parseInt(replyText);
          const selected = movieList.find(m => m.number === num);
          if (!selected) {
            return conn.sendMessage(from, { text: "*Invalid Movie Number.*" }, { quoted: msg });
          }

          await conn.sendMessage(from, { react: { text: "🎯", key: msg.key } });

          const movieUrl = `https://m-api-five.vercel.app/movie/cinemx/details?url=${encodeURIComponent(selected.link)}`;
          const movieRes = await axios.get(movieUrl);
          const movie = movieRes.data.result;

          const dllinks = movie?.dllinks || [];

          if (!dllinks.length) {
            return conn.sendMessage(from, { text: "*No download links available.*" }, { quoted: msg });
          }

          let info =
            `🎬 *${movie.title || selected.title}*\n\n` +
            `📅 *Date:* ${movie.date || selected.year || "N/A"}\n` +
            `⭐ *Rating:* ${movie.rating ?? selected.imdb ?? "N/A"}\n` +
            `⏱️ *Duration:* ${movie.duration || "N/A"}\n` +
            `🎭 *Genres:* ${(movie.genres || selected.genres)?.join(", ") || "N/A"}\n` +
            `🎞️ *Directors:* ${movie.directors?.join(", ") || "N/A"}\n\n` +
            `🎥 *𝑫𝒐𝒘𝒏𝒍𝒐𝒂𝒅 𝑳𝒊𝒏𝒌𝒔:* 📥\n\n`;

          dllinks.forEach((d, i) => {
            const optLabel = d.language || d.server || "Direct";
            info += `♦️ ${i + 1}. *${d.quality}* — ${d.size} (${optLabel})\n`;
          });
          info += "\n🔢 *Reply with number to download.*";

          const movieImage = movie.image || selected.image;

          const downloadMsg = await conn.sendMessage(from, {
            image: { url: movieImage },
            caption: info
          }, { quoted: msg });

          movieMap.set(downloadMsg.key.id, { selected, movie, downloads: dllinks });
        }

        else if (movieMap.has(repliedId)) {
          const { selected, movie, downloads } = movieMap.get(repliedId);
          const num = parseInt(replyText);
          const chosen = downloads[num - 1];
          if (!chosen) {
            return conn.sendMessage(from, { text: "*Invalid number.*" }, { quoted: msg });
          }

          await conn.sendMessage(from, { react: { text: "📥", key: msg.key } });

          const size = (chosen.size || "").toLowerCase();
          const sizeGB = size.includes("gb") ? parseFloat(size) : parseFloat(size) / 1024;

          if (sizeGB > 2) {
            return conn.sendMessage(from, { text: `⚠️ *Large File (${chosen.size})*` }, { quoted: msg });
          }

          const titleText = movie?.title || selected.title;

          await conn.sendMessage(from, {
            document: { url: chosen.dllink },
            mimetype: "video/mp4",
            fileName: `${titleText} - ${chosen.quality}.mp4`,
            caption: `🎬 *${titleText}*\n🎥 *${chosen.quality}*\n\n> Powered by 𝙳𝙰𝚁𝙺-𝙺𝙽𝙸𝙶𝙷𝚃-𝚇𝙼𝙳`
          }, { quoted: msg });
        }
      } catch (err) {
        await conn.sendMessage(from, { text: `*Error:* ${err.message}` }, { quoted: msg });
      }
    };

    conn.ev.on("messages.upsert", listener);

  } catch (err) {
    await conn.sendMessage(from, { text: `*Error:* ${err.message}` }, { quoted: mek });
  }
});

cmd({
  pattern: "baiscopes",
  alias: ["bais"],
  react: "🎬",
  filename: __filename
}, async (conn, mek, m, { from, q }) => {

  if (!q) {
    return await conn.sendMessage(from, {
      text: "Use: .baiscopes <movie name>"
    }, { quoted: mek });
  }

  try {
    const cacheKey = `baiscopes_${q.toLowerCase()}`;
    let data = movieCache.get(cacheKey);

    if (!data) {
      const url = `https://m-api-five.vercel.app/movie/baiscopes/search?text=${encodeURIComponent(q)}`;
      const res = await axios.get(url, { timeout: 15000 });
      data = res.data;

      if (!data.status || !data.result?.length) {
        throw new Error("No results found for your query.");
      }

      movieCache.set(cacheKey, data);
    }

    const movieList = data.result.map((m, i) => ({
      number: i + 1,
      title: m.title,
      link: m.link,
      image: m.image,
      type: m.type,
      rating: m.rating,
      year: m.year
    }));

    let textList = "🔢 𝑅𝑒𝑝𝑙𝑦 𝐵𝑒𝑙𝑜ｗ 𝑁𝑢𝑚𝑏𝑒𝑟\n━━━━━━━━━━━━━━━━━\n\n";
    movieList.forEach((m) => {
      textList += `🔸 *${m.number}. ${m.title}*\n`;
    });
    textList += "\n💬 *Reply with movie number to view details.*";

    const sentMsg = await conn.sendMessage(from, {
      text: `*🔍 𝐁𝐀𝐈𝐒𝐂𝐎𝐏𝐄𝐒 𝑪𝑰𝑵𝑬𝑴𝑨 𝑺𝑬𝑨𝑹𝑪𝑯 🎥*\n\n${textList}\n\n> Powered by 𝙳𝙰𝚁𝙺-𝙺𝙽𝙸𝙶𝙷𝚃-𝚇𝙼𝙳`
    }, { quoted: mek });

    const movieMap = new Map();

    const listener = async (update) => {
      const msg = update.messages?.[0];
      if (!msg?.message?.extendedTextMessage) return;

      const replyText = msg.message.extendedTextMessage.text.trim();
      const repliedId = msg.message.extendedTextMessage.contextInfo?.stanzaId;

      if (replyText.toLowerCase() === "done") {
        conn.ev.off("messages.upsert", listener);
        return conn.sendMessage(from, { text: "✅ *Cancelled.*" }, { quoted: msg });
      }

      if (repliedId === sentMsg.key.id) {
        const num = parseInt(replyText);
        const selected = movieList.find(m => m.number === num);
        if (!selected) {
          return conn.sendMessage(from, { text: "*Invalid Movie Number.*" }, { quoted: msg });
        }

        await conn.sendMessage(from, { react: { text: "🎯", key: msg.key } });

        const movieUrl = `https://m-api-five.vercel.app/movie/baiscopes/details?url=${encodeURIComponent(selected.link)}`;
        const movieRes = await axios.get(movieUrl, { timeout: 20000 });
        const movie = movieRes.data?.result;

        const dllinks = movie?.dllinks?.filter(d => d.dllink && !d.dllink.includes("t.me")) || [];

        if (!dllinks.length) {
          return conn.sendMessage(from, { text: "*No direct download links available.*" }, { quoted: msg });
        }

        let info =
          `🎬 *${movie.maintitle}*\n\n` +
          `📂 *Type:* ${selected.type}\n` +
          `📅 *Date:* ${movie.date}\n` +
          `⭐ *Rating:* ${selected.rating}\n\n` +
          `🎥 *𝑫𝒐𝒘𝒏𝒍𝒐𝒂𝒅 𝑳𝒊𝒏𝒌𝒔:* 📥\n\n`;

        dllinks.forEach((d, i) => {
          info += `♦️ ${i + 1}. *${d.option || "Download"}* — ${d.size || "N/A"} (Clicks: ${d.clicks || "0"})\n`;
        });
        info += "\n🔢 *Reply with number to download.*";

        const movieImage = movie.image || selected.image;
        
        const downloadMsg = await conn.sendMessage(from, {
            image: { url: movieImage },
            caption: info
          }, { quoted: msg });
        
        movieMap.set(downloadMsg.key.id, { selected, movie, downloads: dllinks });
      }

      else if (movieMap.has(repliedId)) {
        const { selected, movie, downloads } = movieMap.get(repliedId);
        const num = parseInt(replyText);
        const chosen = downloads[num - 1];
        if (!chosen) {
          return conn.sendMessage(from, { text: "*Invalid number.*" }, { quoted: msg });
        }

        await conn.sendMessage(from, { react: { text: "📥", key: msg.key } });

        const size = chosen.size.toLowerCase();
        const sizeGB = size.includes("gb") ? parseFloat(size) : parseFloat(size) / 1024;

        if (sizeGB > 2) {
          return conn.sendMessage(from, { text: `⚠️ *Large File (${chosen.size})*` }, { quoted: msg });
        }

        await conn.sendMessage(from, {
          document: { url: chosen.dllink },
          mimetype: "video/mp4",
          fileName: `${selected.title} - ${chosen.option}.mp4`,
          caption: `🎬 *${selected.title}*\n🎥 *${chosen.option}*\n\n> Powered by 𝙳𝙰𝚁𝙺-𝙺𝙽𝙸𝙶𝙷𝚃-𝚇𝙼𝙳`
        }, { quoted: msg });
      }
    };

    conn.ev.on("messages.upsert", listener);

  } catch (err) {
    await conn.sendMessage(from, { text: `*Error:* ${err.message}` }, { quoted: mek });
  }
});

cmd({
  pattern: "piratelk",
  alias: ["pirate"],
  react: "🎬",
  filename: __filename
}, async (conn, mek, m, { from, q }) => {

  if (!q) {
    return await conn.sendMessage(from, {
      text: "Use: .piratelk <movie name>"
    }, { quoted: mek });
  }

  try {
    const cacheKey = `piratelk_${q.toLowerCase()}`;
    let data = movieCache.get(cacheKey);

    if (!data) {
      const url = `https://m-api-five.vercel.app/movie/piratelk/search?text=${encodeURIComponent(q)}`;
      const res = await axios.get(url);
      data = res.data;

      if (!data.status || !data.result?.length) {
        throw new Error("No results found for your query.");
      }

      movieCache.set(cacheKey, data);
    }

    const movieList = data.result.map((item, i) => ({
      number: i + 1,
      title: item.title,
      link: item.link,
      image: item.image,
      date: item.date,
      views: item.views,
      imdb: item.imdb
    }));

    let textList = "🔢 𝑅𝑒𝑝𝑙𝑦 𝐵𝑒𝑙𝑜ｗ 𝑁𝑢𝑚𝑏𝑒𝑟\n━━━━━━━━━━━━━━━━━\n\n";
    movieList.forEach((item) => {
      textList += `🔸 *${item.number}. ${item.title}*\n`;
    });
    textList += "\n💬 *Reply with movie number to view details.*";

    const sentMsg = await conn.sendMessage(from, {
      text: `*🔍 𝐏𝐈𝐑𝐀𝐓𝐄𝐋𝐊 𝐂𝐈𝐍𝐄𝐌𝐀 𝐒𝐄𝐀𝐑𝐂𝐇 🎥*\n\n${textList}\n\n> Powered by 𝙳𝙰𝚁𝙺-𝙺𝙽𝙸𝙶𝙷𝚃-𝚇𝙼𝙳`
    }, { quoted: mek });

    const movieMap = new Map();

    const listener = async (update) => {
      const msg = update.messages?.[0];
      if (!msg?.message?.extendedTextMessage) return;

      const replyText = msg.message.extendedTextMessage.text.trim();
      const repliedId = msg.message.extendedTextMessage.contextInfo?.stanzaId;

      if (replyText.toLowerCase() === "done") {
        conn.ev.off("messages.upsert", listener);
        return conn.sendMessage(from, { text: "✅ *Cancelled.*" }, { quoted: msg });
      }

      if (repliedId === sentMsg.key.id) {
        const num = parseInt(replyText);
        const selected = movieList.find(item => item.number === num);
        if (!selected) {
          return conn.sendMessage(from, { text: "*Invalid Movie Number.*" }, { quoted: msg });
        }

        await conn.sendMessage(from, { react: { text: "🎯", key: msg.key } });

        const movieUrl = `https://m-api-five.vercel.app/movie/piratelk/details?url=${encodeURIComponent(selected.link)}`;
        const movieRes = await axios.get(movieUrl);
        const movie = movieRes.data?.result;

        if (!movie) {
          return conn.sendMessage(from, { text: "*Failed to fetch movie details.*" }, { quoted: msg });
        }

        const flatDownloads = [];

        if (movie.downloads?.GoogleDrive?.length) {
          movie.downloads.GoogleDrive.forEach(d => flatDownloads.push({ source: "GoogleDrive", title: d.title, url: d.url }));
        }

        if (movie.downloads?.Mega?.length) {
          movie.downloads.Mega.forEach(d => flatDownloads.push({ source: "Mega", title: d.title, url: d.url }));
        }

        if (!flatDownloads.length) {
          return conn.sendMessage(from, { text: "*No movie download links available.*" }, { quoted: msg });
        }

        let info =
          `🎬 *${movie.maintitle || movie.title}*\n\n` +
          `📅 *Date:* ${movie.date}\n` +
          `👁️ *Views:* ${selected.views}\n` +
          `⭐ *IMDb:* ${movie.imdb || selected.imdb}\n\n` +
          `🎥 *𝑫𝒐𝒘𝒏𝒍𝒐𝒂𝒅 𝑳𝒊𝒏𝒌𝒔:* 📥\n\n`;

        flatDownloads.forEach((d, i) => {
          info += `♦️ ${i + 1}. *[${d.source}]* ${d.title}\n`;
        });
        info += "\n🔢 *Reply with number to download.*";

        const movieImage = movie.image || selected.image;

        const downloadMsg = await conn.sendMessage(from, {
          image: { url: movieImage },
          caption: info
        }, { quoted: msg });

        movieMap.set(downloadMsg.key.id, { selected, movie, downloads: flatDownloads });
      }

      else if (movieMap.has(repliedId)) {
        const { selected, movie, downloads } = movieMap.get(repliedId);

        const num = parseInt(replyText);
        const chosen = downloads[num - 1];

        if (!chosen) {
          return conn.sendMessage(from, { text: "*Invalid number.*" }, { quoted: msg });
        }

        if (chosen.title) {
          const match = chosen.title.match(/(\d+(?:\.\d+)?)\s*(GB|MB)/i);
          if (match) {
            const sizeVal = parseFloat(match[1]), unit = match[2].toUpperCase();
            if ((unit === "GB" ? sizeVal : sizeVal / 1024) > 2) {
              return conn.sendMessage(from, { text: `⚠️ *Large File (${sizeVal}${unit})*` }, { quoted: msg });
            }
          }
        }

        await conn.sendMessage(from, { react: { text: "⏳", key: msg.key } });

        let finalDownloadUrl = "";

        if (chosen.source === "GoogleDrive" || chosen.url.includes("drive.google.com")) {
          const gdriveRes = await axios.get(`https://m-api-five.vercel.app/downloader/gdrive?url=${encodeURIComponent(chosen.url)}`);
          finalDownloadUrl = gdriveRes.data?.result?.downloadUrl;
        }
        else if (chosen.source === "Mega" || chosen.url.includes("mega.nz")) {
          const megaRes = await axios.get(`https://m-api-five.vercel.app/downloader/megadl?url=${encodeURIComponent(chosen.url)}`);
          finalDownloadUrl = megaRes.data?.result?.downloadurl;
        }

        if (!finalDownloadUrl) {
          return conn.sendMessage(from, { text: "⚠️ *Unable to generate direct download link.*" }, { quoted: msg });
        }

        await conn.sendMessage(from, { react: { text: "📥", key: msg.key } });
        
        await conn.sendMessage(from, {
          document: { url: finalDownloadUrl },
          mimetype: "video/mp4",
          fileName: `${movie.title || selected.title} - ${chosen.title}.mp4`,
          caption: `🎬 *${movie.title || selected.title}*\n🎥 *Quality:* ${chosen.title}\n\n> Powered by 𝙳𝙰𝚁𝙺-𝙺𝙽𝙸𝙶𝙷𝚃-𝚇𝙼𝙳`
        }, { quoted: msg });
      }
    };

    conn.ev.on("messages.upsert", listener);

  } catch (err) {
    await conn.sendMessage(from, { text: `*Error:* ${err.message}` }, { quoted: mek });
  }
});

cmd({
  pattern: "helasub",
  alias: ["hs"],
  react: "🎬",
  filename: __filename
}, async (conn, mek, m, { from, q }) => {

  if (!q) {
    return await conn.sendMessage(from, {
      text: "Use: .helasub <movie name>"
    }, { quoted: mek });
  }

  try {
    const cacheKey = `helasub_${q.toLowerCase()}`;
    let data = movieCache.get(cacheKey);

    if (!data) {
      const url = `https://m-api-five.vercel.app/movie/helasub/search?text=${encodeURIComponent(q)}`;
      const res = await axios.get(url);
      data = res.data;

      if (!data.status || !data.result?.length) {
        throw new Error("No results found for your query.");
      }

      movieCache.set(cacheKey, data);
    }

    const movieList = data.result.map((m, i) => ({
      number: i + 1,
      title: m.title,
      link: m.link,
      image: m.image,
      type: m.type,
      language: m.language,
      quality: m.quality
    }));

    let textList = "🔢 𝑅𝑒𝑝𝑙𝑦 𝐵𝑒𝑙𝑜ｗ 𝑁𝑢𝑚𝑏𝑒𝑟\n━━━━━━━━━━━━━━━━━\n\n";
    movieList.forEach((m) => {
      textList += `🔸 *${m.number}. ${m.title}*\n`;
    });
    textList += "\n💬 *Reply with movie number to view details.*";

    const sentMsg = await conn.sendMessage(from, {
      text: `*🔍 𝑯𝑬𝑳𝑨𝑺𝑼𝑩 𝑪𝑰𝑵𝑬𝑴𝑨 𝑺𝑬𝑨𝑹𝑪𝑯 🎥*\n\n${textList}\n\n> Powered by 𝙳𝙰𝚁𝙺-𝙺𝙽𝙸𝙶𝙷𝚃-𝚇𝙼𝙳`
    }, { quoted: mek });

    const movieMap = new Map();

    const listener = async (update) => {
      const msg = update.messages?.[0];
      if (!msg?.message?.extendedTextMessage) return;

      const replyText = msg.message.extendedTextMessage.text.trim();
      const repliedId = msg.message.extendedTextMessage.contextInfo?.stanzaId;

      if (replyText.toLowerCase() === "done") {
        conn.ev.off("messages.upsert", listener);
        return conn.sendMessage(from, { text: "✅ *Cancelled.*" }, { quoted: msg });
      }

      try {
        if (repliedId === sentMsg.key.id) {
          const num = parseInt(replyText);
          const selected = movieList.find(m => m.number === num);
          if (!selected) {
            return conn.sendMessage(from, { text: "*Invalid Movie Number.*" }, { quoted: msg });
          }

          await conn.sendMessage(from, { react: { text: "🎯", key: msg.key } });

          const movieUrl = `https://m-api-five.vercel.app/movie/helasub/details?url=${encodeURIComponent(selected.link)}`;
          const movieRes = await axios.get(movieUrl);
          const movie = movieRes.data.result;

          const dllinks = movie?.dllinks || [];

          if (!dllinks.length) {
            return conn.sendMessage(from, { text: "*No download links available.*" }, { quoted: msg });
          }

          let info =
            `🎬 *${movie.title}*\n\n` +
            `📅 *Date:* ${movie.date}\n` +
            `📂 *Type:* ${selected.type}\n` +
            `🌐 *Language:* ${selected.language}\n` +
            `⭐ *Quality:* ${selected.quality || "N/A"}\n\n` +
            `🎥 *𝑫𝒐𝒘𝒏𝒍𝒐𝒂𝒅 𝑳𝒊𝒏𝒌𝒔:* 📥\n\n`;

          dllinks.forEach((d, i) => {
            info += `♦️ ${i + 1}. *${d.quality}* — ${d.size} (${d.option || "Download"})\n`;
          });
          info += "\n🔢 *Reply with number to download.*";

          const movieImage = movie.image || selected.image;

          const downloadMsg = await conn.sendMessage(from, {
            image: { url: movieImage },
            caption: info
          }, { quoted: msg });

          movieMap.set(downloadMsg.key.id, { selected, movie, downloads: dllinks });
        }

        else if (movieMap.has(repliedId)) {
          const { selected, movie, downloads } = movieMap.get(repliedId);
          const num = parseInt(replyText);
          const chosen = downloads[num - 1];
          if (!chosen) {
            return conn.sendMessage(from, { text: "*Invalid number.*" }, { quoted: msg });
          }

          await conn.sendMessage(from, { react: { text: "📥", key: msg.key } });

          const size = (chosen.size || "").toLowerCase();
          const sizeGB = size.includes("gb") ? parseFloat(size) : parseFloat(size) / 1024;

          if (sizeGB > 2) {
            return conn.sendMessage(from, { text: `⚠️ *Large File (${chosen.size})*` }, { quoted: msg });
          }

          await conn.sendMessage(from, {
            document: { url: chosen.dllink },
            mimetype: "video/mp4",
            fileName: `${selected.title} - ${chosen.quality}.mp4`,
            caption: `🎬 *${selected.title}*\n🎥 *${chosen.quality}*\n\n> Powered by 𝙳𝙰𝚁𝙺-𝙺𝙽𝙸𝙶𝙷𝚃-𝚇𝙼𝙳`
          }, { quoted: msg });
        }
      } catch (err) {
        await conn.sendMessage(from, { text: `*Error:* ${err.message}` }, { quoted: msg });
      }
    };

    conn.ev.on("messages.upsert", listener);

  } catch (err) {
    await conn.sendMessage(from, { text: `*Error:* ${err.message}` }, { quoted: mek });
  }
});

cmd({
  pattern: "cinesl",
  alias: ["csl"],
  react: "🎬",
  filename: __filename
}, async (conn, mek, m, { from, q }) => {

  if (!q) {
    return await conn.sendMessage(from, {
      text: "Use: .cinesl <movie name>"
    }, { quoted: mek });
  }

  try {
    const cacheKey = `cinesl_${q.toLowerCase()}`;
    let data = movieCache.get(cacheKey);

    if (!data) {
      const url = `https://m-api-five.vercel.app/movie/cinesl/search?text=${encodeURIComponent(q)}`;
      const res = await axios.get(url);
      data = res.data;

      if (!data.status || !data.result?.length) {
        throw new Error("No results found for your query.");
      }

      movieCache.set(cacheKey, data);
    }

    const movieList = data.result.map((m, i) => ({
      number: i + 1,
      title: m.title,
      link: m.link,
      image: m.image,
      type: m.type,
      year: m.year,
      language: m.language
    }));

    let textList = "🔢 𝑅𝑒𝑝𝑙𝑦 𝐵𝑒𝑙𝑜ｗ 𝑁𝑢𝑚𝑏𝑒𝑟\n━━━━━━━━━━━━━━━━━\n\n";
    movieList.forEach((m) => {
      textList += `🔸 *${m.number}. ${m.title}*\n`;
    });
    textList += "\n💬 *Reply with movie number to view details.*";

    const sentMsg = await conn.sendMessage(from, {
      text: `*🔍 𝑪𝑰𝑵𝑬𝑺𝑳 𝑪𝑰𝑵𝑬𝑴𝑨 𝑺𝑬𝑨𝑹𝑪𝑯 🎥*\n\n${textList}\n\n> Powered by 𝙳𝙰𝚁𝙺-𝙺𝙽𝙸𝙶𝙷𝚃-𝚇𝙼𝙳`
    }, { quoted: mek });

    const movieMap = new Map();

    const listener = async (update) => {
      const msg = update.messages?.[0];
      if (!msg?.message) return;

      const ext = msg.message.extendedTextMessage;
      const replyText = (ext?.text || msg.message.conversation || "").trim();
      const repliedId = ext?.contextInfo?.stanzaId;

      if (!replyText || !repliedId) return;

      if (replyText.toLowerCase() === "done") {
        conn.ev.off("messages.upsert", listener);
        return conn.sendMessage(from, { text: "✅ *Cancelled.*" }, { quoted: msg });
      }

      try {
        if (repliedId === sentMsg.key.id) {
          const num = parseInt(replyText);
          const selected = movieList.find(m => m.number === num);
          if (!selected) {
            return conn.sendMessage(from, { text: "*Invalid Movie Number.*" }, { quoted: msg });
          }

          await conn.sendMessage(from, { react: { text: "🎯", key: msg.key } });

          const movieUrl = `https://m-api-five.vercel.app/movie/cinesl/details?url=${encodeURIComponent(selected.link)}`;
          const movieRes = await axios.get(movieUrl);
          const movie = movieRes.data.result;

          const dllinks = movie?.dllinks?.filter(d => d.dllink && !d.dllink.includes("t.me")) || [];

          if (!dllinks.length) {
            return conn.sendMessage(from, { text: "*No download links available.*" }, { quoted: msg });
          }

          let info =
            `🎬 *${movie?.title || selected.title}*\n\n` +
            `📅 *Year:* ${selected.year || "N/A"}\n` +
            `🗓️ *Date:* ${movie?.date || "N/A"}\n` +
            `📂 *Type:* ${selected.type || "N/A"}\n` +
            `🌐 *Language:* ${selected.language || "N/A"}\n\n` +
            `🎥 *𝑫𝒐𝒘𝒏𝒍𝒐𝒂𝒅 𝑳𝒊𝒏𝒌𝒔:* 📥\n\n`;

          dllinks.forEach((d, i) => {
            info += `♦️ ${i + 1}. *${d.quality}* — ${d.size} (${d.option})\n`;
          });
          info += "\n🔢 *Reply with number to download.*";

          const movieImage = movie?.image || selected.image;

          const downloadMsg = await conn.sendMessage(from, {
            image: { url: movieImage },
            caption: info
          }, { quoted: msg });

          movieMap.set(downloadMsg.key.id, { selected, movie, downloads: dllinks });
        }

        else if (movieMap.has(repliedId)) {
          const { selected, movie, downloads } = movieMap.get(repliedId);
          const num = parseInt(replyText);
          const chosen = downloads[num - 1];
          if (!chosen) {
            return conn.sendMessage(from, { text: "*Invalid number.*" }, { quoted: msg });
          }

          await conn.sendMessage(from, { react: { text: "📥", key: msg.key } });

          const size = (chosen.size || "").toLowerCase();
          const sizeGB = size.includes("gb") ? parseFloat(size) : parseFloat(size) / 1024;

          if (sizeGB > 2) {
            return conn.sendMessage(from, { text: `⚠️ *Large File (${chosen.size})*` }, { quoted: msg });
          }

          let finalDownloadUrl = chosen.dllink;

          if (chosen.option === "drive.google.com" || chosen.dllink.includes("drive.google.com")) {
            const gdriveRes = await axios.get(`https://m-api-five.vercel.app/downloader/gdrive?url=${encodeURIComponent(chosen.dllink)}`);
            finalDownloadUrl = gdriveRes.data?.result?.downloadUrl;
            
          } else if (chosen.option === "mega.nz" || chosen.dllink.includes("mega.nz")) {
            const megaRes = await axios.get(`https://m-api-five.vercel.app/downloader/megadl?url=${encodeURIComponent(chosen.dllink)}`);
            finalDownloadUrl = megaRes.data?.result?.downloadurl;
            
          } else if (chosen.option === "pixeldrain.com" || chosen.dllink.includes("pixeldrain.com")) {
            const pdMatch = chosen.dllink.match(/pixeldrain\.com\/u\/([a-zA-Z0-9]+)/);
            if (pdMatch) {
              finalDownloadUrl = `https://pixeldrain.com/api/file/${pdMatch[1]}?download`;
            }
          }

          if (!finalDownloadUrl) {
            return conn.sendMessage(from, { text: "⚠️ *Unable to generate direct download link.*" }, { quoted: msg });
          }

          await conn.sendMessage(from, {
            document: { url: finalDownloadUrl },
            mimetype: "video/mp4",
            fileName: `${movie?.title || selected.title} - ${chosen.quality}.mp4`,
            caption: `🎬 *${movie?.title || selected.title}*\n🎥 *${chosen.quality}*\n\n> Powered by 𝙳𝙰𝚁𝙺-𝙺𝙽𝙸𝙶𝙷𝚃-𝚇𝙼𝙳`
          }, { quoted: msg });
        }
      } catch (err) {
        await conn.sendMessage(from, { text: `*Error:* ${err.message}` }, { quoted: msg });
      }
    };

    conn.ev.on("messages.upsert", listener);

  } catch (err) {
    await conn.sendMessage(from, { text: `*Error:* ${err.message}` }, { quoted: mek });
  }
});

cmd({
  pattern: "lankasubz",
  alias: ["lsz"],
  react: "🎬",
  filename: __filename
}, async (conn, mek, m, { from, q }) => {

  if (!q) {
    return await conn.sendMessage(from, {
      text: "Use: .lankasubz <movie name>"
    }, { quoted: mek });
  }

  try {
    const cacheKey = `lankasubz_${q.toLowerCase()}`;
    let data = movieCache.get(cacheKey);

    if (!data) {
      const url = `https://m-api-five.vercel.app/movie/lankasubz/search?text=${encodeURIComponent(q)}`;
      const res = await axios.get(url);
      data = res.data;

      if (!data.status || !data.result?.length) {
        throw new Error("No results found for your query.");
      }

      movieCache.set(cacheKey, data);
    }

    const movieList = data.result.map((m, i) => ({
      number: i + 1,
      title: m.title,
      link: m.link,
      image: m.image,
      type: m.type,
      rating: m.rating,
      year: m.year
    }));

    let textList = "🔢 𝑅𝑒𝑝𝑙𝑦 𝐵𝑒𝑙𝑜ｗ 𝑁𝑢𝑚𝑏𝑒𝑟\n━━━━━━━━━━━━━━━━━\n\n";
    movieList.forEach((m) => {
      textList += `🔸 *${m.number}. ${m.title}*\n`;
    });
    textList += "\n💬 *Reply with movie number to view details.*";

    const sentMsg = await conn.sendMessage(from, {
      text: `*🔍 𝑳𝑨𝑵𝑲𝑨𝑺𝑼𝑩𝒁 𝑪𝑰𝑵𝑬𝑴𝑨 𝑺𝑬𝑨𝑹𝑪𝑯 🎥*\n\n${textList}\n\n> Powered by 𝙳𝙰𝚁𝙺-𝙺𝙽𝙸𝙶𝙷𝚃-𝚇𝙼𝙳`
    }, { quoted: mek });

    const movieMap = new Map();

    const listener = async (update) => {
      const msg = update.messages?.[0];
      if (!msg?.message?.extendedTextMessage) return;

      const replyText = msg.message.extendedTextMessage.text.trim();
      const repliedId = msg.message.extendedTextMessage.contextInfo?.stanzaId;

      if (replyText.toLowerCase() === "done") {
        conn.ev.off("messages.upsert", listener);
        return conn.sendMessage(from, { text: "✅ *Cancelled.*" }, { quoted: msg });
      }

      try {
        if (repliedId === sentMsg.key.id) {
          const num = parseInt(replyText);
          const selected = movieList.find(m => m.number === num);
          if (!selected) {
            return conn.sendMessage(from, { text: "*Invalid Movie Number.*" }, { quoted: msg });
          }

          await conn.sendMessage(from, { react: { text: "🎯", key: msg.key } });

          const movieUrl = `https://m-api-five.vercel.app/movie/lankasubz/details?url=${encodeURIComponent(selected.link)}`;
          const movieRes = await axios.get(movieUrl);
          const movie = movieRes.data.result;

          const dllinks = movie?.dllinks?.filter(d => d.dllink && !d.dllink.includes("t.me")) || [];

          if (!dllinks.length) {
            return conn.sendMessage(from, { text: "*No download links available.*" }, { quoted: msg });
          }

          let info =
            `🎬 *${movie.title}*\n\n` +
            `📅 *Year:* ${selected.year}\n` +
            `📂 *Type:* ${selected.type}\n` +
            `⭐ *Rating:* ${selected.rating}\n\n` +
            `🎥 *𝑫𝒐𝒘𝒏𝒍𝒐𝒂𝒅 𝑳𝒊𝒏𝒌𝒔:* 📥\n\n`;

          dllinks.forEach((d, i) => {
            info += `♦️ ${i + 1}. *${d.quality}* — ${d.size} (${d.option})\n`;
          });
          info += "\n🔢 *Reply with number to download.*";

          const movieImage = movie.image || selected.image;

          const downloadMsg = await conn.sendMessage(from, {
            image: { url: movieImage },
            caption: info
          }, { quoted: msg });

          movieMap.set(downloadMsg.key.id, { selected, movie, downloads: dllinks });
        }
          
        else if (movieMap.has(repliedId)) {
          const { selected, movie, downloads } = movieMap.get(repliedId);
          const num = parseInt(replyText);
          const chosen = downloads[num - 1];
          if (!chosen) {
            return conn.sendMessage(from, { text: "*Invalid number.*" }, { quoted: msg });
          }

          await conn.sendMessage(from, { react: { text: "📥", key: msg.key } });

          const size = (chosen.size || "").toLowerCase();
          const sizeGB = size.includes("gb") ? parseFloat(size) : parseFloat(size) / 1024;

          if (sizeGB > 2) {
            return conn.sendMessage(from, { text: `⚠️ *Large File (${chosen.size})*` }, { quoted: msg });
          }

          await conn.sendMessage(from, {
            document: { url: chosen.dllink },
            mimetype: "video/mp4",
            fileName: `${selected.title} - ${chosen.quality}.mp4`,
            caption: `🎬 *${selected.title}*\n🎥 *${chosen.quality}*\n\n> Powered by 𝙳𝙰𝚁𝙺-𝙺𝙽𝙸𝙶𝙷𝚃-𝚇𝙼𝙳`
          }, { quoted: msg });
        }
      } catch (err) {
        await conn.sendMessage(from, { text: `*Error:* ${err.message}` }, { quoted: msg });
      }
    };

    conn.ev.on("messages.upsert", listener);

  } catch (err) {
    await conn.sendMessage(from, { text: `*Error:* ${err.message}` }, { quoted: mek });
  }
});

cmd({
  pattern: "subzlk",
  alias: ["subz"],
  react: "🎬",
  filename: __filename
}, async (conn, mek, m, { from, q }) => {

  if (!q) {
    return await conn.sendMessage(from, {
      text: "Use: .subzlk <movie name>"
    }, { quoted: mek });
  }

  try {
    const cacheKey = `subzlk_${q.toLowerCase()}`;
    let data = movieCache.get(cacheKey);

    if (!data) {
      const url = `https://m-api-five.vercel.app/movie/subzlk/search?text=${encodeURIComponent(q)}`;
      const res = await axios.get(url);
      data = res.data;

      if (!data.status || !data.result?.length) {
        throw new Error("No results found for your query.");
      }

      movieCache.set(cacheKey, data);
    }
    
    const movieList = data.result.map((item, i) => ({
      number: i + 1,
      title: item.title,
      link: item.link,
      image: item.image,
      type: item.type,
      rating: item.rating,
      year: item.year
    }));

    let textList = "🔢 𝑅𝑒𝑝𝑙𝑦 𝐵𝑒𝑙𝑜ｗ 𝑁𝑢𝑚𝑏𝑒𝑟\n━━━━━━━━━━━━━━━━━\n\n";
    movieList.forEach((item) => {
      textList += `🔸 *${item.number}. ${item.title}*\n`;
    });
    textList += "\n💬 *Reply with movie number to view details.*";

    const sentMsg = await conn.sendMessage(from, {
      text: `*🔍 𝐒𝐔𝐁𝐙𝐋𝐊 𝑪𝑰𝑵𝑬𝑴𝑨 𝑺𝑬𝑨𝑹𝑪𝑯 🎥*\n\n${textList}\n\n> Powered by 𝙳𝙰𝚁𝙺-𝙺𝙽𝙸𝙶𝙷𝚃-𝚇𝙼𝙳`
    }, { quoted: mek });

    const movieMap = new Map();

    const listener = async (update) => {
      const msg = update.messages?.[0];
      if (!msg?.message?.extendedTextMessage) return;

      const replyText = msg.message.extendedTextMessage.text.trim();
      const repliedId = msg.message.extendedTextMessage.contextInfo?.stanzaId;

      if (replyText.toLowerCase() === "done") {
        conn.ev.off("messages.upsert", listener);
        return conn.sendMessage(from, { text: "✅ *Cancelled.*" }, { quoted: msg });
      }

      if (repliedId === sentMsg.key.id) {
        const num = parseInt(replyText);
        const selected = movieList.find(item => item.number === num);
        if (!selected) {
          return conn.sendMessage(from, { text: "*Invalid Movie Number.*" }, { quoted: msg });
        }

        await conn.sendMessage(from, { react: { text: "🎯", key: msg.key } });

        const movieUrl = `https://m-api-five.vercel.app/movie/subzlk/details?url=${encodeURIComponent(selected.link)}`;
        const movieRes = await axios.get(movieUrl);
        const movie = movieRes.data?.result;
        
        const downloads = movie?.downloads || [];

        if (!downloads.length) {
          return conn.sendMessage(from, { text: "*No download links available.*" }, { quoted: msg });
        }

        let info =
          `🎬 *${movie.title}*\n\n` +
          `📅 *Date:* ${movie.date}\n` +
          `📂 *Type:* ${selected.type}\n` +
          `⭐ *Rating:* ${selected.rating}\n\n` +
          `🎥 *𝑫𝒐𝒘𝒏𝒍𝒐𝒂𝒅 𝑳𝒊𝒏𝒌𝒔:* 📥\n\n`;

        downloads.forEach((d, i) => {
          info += `♦️ ${i + 1}. *${d.quality}* — ${d.size} (${d.language})\n`;
        });
        info += "\n🔢 *Reply with number to download.*";

        const movieImage = movie.poster;
        let imgBuffer = null;

          if (movieImage) {
            try {
              const imgRes = await axios.get(movieImage, {
                responseType: "arraybuffer",
                headers: {
                  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
                  "Referer": "https://subzlk.com/"
                }
              });
              imgBuffer = Buffer.from(imgRes.data);
            } catch {
              imgBuffer = null;
            }
          }

          const downloadMsg = imgBuffer
            ? await conn.sendMessage(from, { image: imgBuffer, caption: info }, { quoted: msg })
            : await conn.sendMessage(from, { text: info }, { quoted: msg });
        
        movieMap.set(downloadMsg.key.id, { selected, downloads: downloads });
      }

      else if (movieMap.has(repliedId)) {
        const { selected, downloads } = movieMap.get(repliedId);
        const num = parseInt(replyText);
        const chosen = downloads[num - 1];
        if (!chosen) {
          return conn.sendMessage(from, { text: "*Invalid number.*" }, { quoted: msg });
        }

        await conn.sendMessage(from, { react: { text: "📥", key: msg.key } });

        const size = chosen.size.toLowerCase();
        const sizeGB = size.includes("gb") ? parseFloat(size) : parseFloat(size) / 1024;

        if (sizeGB > 2) {
          return conn.sendMessage(from, { text: `⚠️ *Large File (${chosen.size}) - Bot can only send files under 2GB.*` }, { quoted: msg });
        }
        
        let finalDownloadUrl = chosen.dllink;

        if (chosen.dllink.includes("drive.google.com") || chosen.dllink.includes("usercontent.google.com")) {
          try {
            const gdriveRes = await axios.get(`https://m-api-five.vercel.app/downloader/gdrive?url=${encodeURIComponent(chosen.dllink)}`);
            if (gdriveRes.data?.status && gdriveRes.data?.result?.downloadUrl) {
              finalDownloadUrl = gdriveRes.data.result.downloadUrl;
            }
          } catch (err) {
            console.log("GDrive fetch error:", err.message);
          }
        }

        await conn.sendMessage(from, {
          document: { url: finalDownloadUrl },
          mimetype: "video/mp4",
          fileName: `${selected.title} - ${chosen.quality}.mp4`,
          caption: `🎬 *${selected.title}*\n🎥 *${chosen.quality}*\n\n> Powered by 𝙳𝙰𝚁𝙺-𝙺𝙽𝙸𝙶𝙷𝚃-𝚇𝙼𝙳`
        }, { quoted: msg });
      }
    };

    conn.ev.on("messages.upsert", listener);

  } catch (err) {
    await conn.sendMessage(from, { text: `*Error:* ${err.message}` }, { quoted: mek });
  }
});

cmd({
  pattern: "moviesublk",
  alias: ["mslk", "msl"],
  react: "🎬",
  filename: __filename
}, async (conn, mek, m, { from, q }) => {

  if (!q) {
    return await conn.sendMessage(from, {
      text: "Use: .moviesublk <movie or series name>"
    }, { quoted: mek });
  }

  try {
    const cacheKey = `moviesublk_${q.toLowerCase()}`;
    let data = movieCache.get(cacheKey);

    if (!data) {
      const url = `https://m-api-five.vercel.app/movie/moviesublk/search?text=${encodeURIComponent(q)}`;
      const res = await axios.get(url);
      data = res.data;

      if (!data.status || !data.result?.length) {
        throw new Error("No results found for your query.");
      }

      movieCache.set(cacheKey, data);
    }

    const movieList = data.result.map((m, i) => ({
      number: i + 1,
      title: m.title,
      link: m.link,
      image: m.image,
      type: m.type,
      year: m.year,
      language: m.language,
      quality: m.quality
    }));

    let textList = "🔢 𝑅𝑒𝑝𝑙𝑦 𝐵𝑒𝑙𝑜ｗ 𝑁𝑢𝑚𝑏𝑒𝑟\n━━━━━━━━━━━━━━━━━\n\n";
    movieList.forEach((m) => {
      textList += `🔸 *${m.number}. ${m.title}*\n`;
    });
    textList += "\n💬 *Reply with number to view details.*";

    const sentMsg = await conn.sendMessage(from, {
      text: `*🔍 𝑴𝑶𝑽𝑰𝑬𝑺𝑼𝑩𝑳𝑲 𝑪𝑰𝑵𝑬𝑴𝑨 𝑺𝑬𝑨𝑹𝑪𝑯 🎥*\n\n${textList}\n\n> Powered by 𝙳𝙰𝚁𝙺-𝙺𝙽𝙸𝙶𝙷𝚃-𝚇𝙼𝙳`
    }, { quoted: mek });

    const movieMap = new Map();

    const listener = async (update) => {
      const msg = update.messages?.[0];
      if (!msg?.message) return;

      const ext = msg.message.extendedTextMessage;
      const replyText = (ext?.text || msg.message.conversation || "").trim();
      const repliedId = ext?.contextInfo?.stanzaId;

      if (!replyText || !repliedId) return;

      if (replyText.toLowerCase() === "done") {
        conn.ev.off("messages.upsert", listener);
        return conn.sendMessage(from, { text: "✅ *Cancelled.*" }, { quoted: msg });
      }

      try {
        if (repliedId === sentMsg.key.id) {
          const num = parseInt(replyText);
          const selected = movieList.find(m => m.number === num);
          if (!selected) {
            return conn.sendMessage(from, { text: "*Invalid Number.*" }, { quoted: msg });
          }

          await conn.sendMessage(from, { react: { text: "🎯", key: msg.key } });

          const movieUrl = `https://m-api-five.vercel.app/movie/moviesublk/details?url=${encodeURIComponent(selected.link)}`;
          const movieRes = await axios.get(movieUrl);
          const movie = movieRes.data.result;

          const seasons = movie?.seasons || [];
          const episodeItems = [];

          seasons.forEach((season) => {
            const seasonName = season.name || "Season 1";
            const isMovieSeason = seasonName.toLowerCase() === "movie";

            (season.episodes || []).forEach((ep) => {
              const validDownloads = (ep.downloads || []).filter(
                d => d.url && !d.url.includes("t.me") && d.kind !== "telegram"
              );

              if (validDownloads.length > 0) {
                episodeItems.push({
                  seasonName,
                  isMovieSeason,
                  epNumber: ep.number,
                  label: isMovieSeason
                    ? (movie?.title || selected.title)
                    : (seasons.length > 1 ? `${seasonName} - Episode ${ep.number}` : `Episode ${ep.number}`),
                  downloads: validDownloads
                });
              }
            });
          });

          if (!episodeItems.length) {
            return conn.sendMessage(from, { text: "*No download links available.*" }, { quoted: msg });
          }

          const isSingleMovie = episodeItems.length === 1 && episodeItems[0].isMovieSeason;

          let info =
            `🎬 *${movie?.title || selected.title}*\n\n` +
            `📅 *Year:* ${movie?.year || selected.year || "N/A"}\n` +
            `📂 *Type:* ${selected.type || "N/A"}\n` +
            `🌐 *Language:* ${selected.language || "N/A"}\n` +
            `🎞️ *Quality:* ${selected.quality || "N/A"}\n\n`;

          let mode = "series";
          let items = [];

          if (isSingleMovie) {
            mode = "movie";
            items = episodeItems[0].downloads;
            info += `🎥 *𝑫𝒐𝒘𝒏𝒍𝒐𝒂𝒅 𝑳𝒊𝒏𝒌𝒔:* 📥\n\n`;
            items.forEach((d, i) => {
              info += `♦️ ${i + 1}. *${d.label || selected.quality}* (${d.kind || "Direct"})\n`;
            });
            info += "\n🔢 *Reply with number to download.*";
          } else {
            mode = "series";
            items = episodeItems;
            info += `📺 *Episodes:* 📥\n\n`;
            items.forEach((ep, i) => {
              info += `♦️ ${i + 1}. *${ep.label}*\n`;
            });
            info += "\n🔢 *Reply with episode number to download.*";
          }

          const movieImage = movie?.image || selected.image;

          const downloadMsg = await conn.sendMessage(from, {
            image: { url: movieImage },
            caption: info
          }, { quoted: msg });

          movieMap.set(downloadMsg.key.id, { selected, movie, mode, items });
        }

        else if (movieMap.has(repliedId)) {
          const { selected, movie, mode, items } = movieMap.get(repliedId);
          const num = parseInt(replyText);

          let chosenDownload = null;
          let fileTitle = movie?.title || selected.title;

          if (mode === "movie") {
            chosenDownload = items[num - 1];
            if (!chosenDownload) {
              return conn.sendMessage(from, { text: "*Invalid number.*" }, { quoted: msg });
            }
          } else {
            const chosenEp = items[num - 1];
            if (!chosenEp) {
              return conn.sendMessage(from, { text: "*Invalid episode number.*" }, { quoted: msg });
            }
            chosenDownload = chosenEp.downloads.find(d => d.kind === "drive") || chosenEp.downloads[0];
            fileTitle = `${movie?.title || selected.title} - ${chosenEp.label}`;
          }

          await conn.sendMessage(from, { react: { text: "📥", key: msg.key } });

          let finalDownloadUrl = chosenDownload.url;

          if (chosenDownload.kind === "drive" || chosenDownload.url.includes("drive.google.com") || chosenDownload.url.includes("drive.usercontent.google.com")) {
            const gdriveRes = await axios.get(`https://m-api-five.vercel.app/downloader/gdrive?url=${encodeURIComponent(chosenDownload.url)}`);
            finalDownloadUrl = gdriveRes.data?.result?.downloadUrl || gdriveRes.data?.result?.downloadurl;
          }

          if (!finalDownloadUrl) {
            return conn.sendMessage(from, { text: "⚠️ *Unable to generate direct download link.*" }, { quoted: msg });
          }

          const isSubtitle = chosenDownload.kind === "subtitle" || finalDownloadUrl.endsWith(".ass") || finalDownloadUrl.endsWith(".srt");

          await conn.sendMessage(from, {
            document: { url: finalDownloadUrl },
            mimetype: isSubtitle ? "application/octet-stream" : "video/mp4",
            fileName: isSubtitle ? `${fileTitle}.ass` : `${fileTitle} - ${selected.quality}.mp4`,
            caption: `🎬 *${fileTitle}*\n🎥 *${chosenDownload.label || selected.quality}*\n\n> Powered by 𝙳𝙰𝚁𝙺-𝙺𝙽𝙸𝙶𝙷𝚃-𝚇𝙼𝙳`
          }, { quoted: msg });
        }
      } catch (err) {
        await conn.sendMessage(from, { text: `*Error:* ${err.message}` }, { quoted: msg });
      }
    };

    conn.ev.on("messages.upsert", listener);

  } catch (err) {
    await conn.sendMessage(from, { text: `*Error:* ${err.message}` }, { quoted: mek });
  }
});

cmd({
  pattern: "pupilvideo",
  alias: ["pupil"],
  react: "🎬",
  filename: __filename
}, async (conn, mek, m, { from, q }) => {

  if (!q) {
    return await conn.sendMessage(from, {
      text: "Use: .pupilvideo <movie name>"
    }, { quoted: mek });
  }

  try {
    const cacheKey = `pupilvideo_${q.toLowerCase()}`;
    let data = movieCache.get(cacheKey);

    if (!data) {
      const url = `https://m-api-five.vercel.app/movie/pupilvideo/search?text=${encodeURIComponent(q)}`;
      const res = await axios.get(url);
      data = res.data;

      if (!data.status || !data.result?.length) {
        throw new Error("No results found for your query.");
      }

      movieCache.set(cacheKey, data);
    }
    
    const movieList = data.result.map((m, i) => ({
      number: i + 1,
      title: m.title,
      link: m.link,
      image: m.highimage || m.image,
      date: m.date,
      author: m.author,
      tag: m.labels ? m.labels.join(", ") : "N/A"
    }));

    let textList = "🔢 𝑅𝑒𝑝𝑙𝑦 𝐵𝑒𝑙𝑜ｗ 𝑁𝑢𝑚𝑏𝑒𝑟\n━━━━━━━━━━━━━━━━━\n\n";
    movieList.forEach((m) => {
      textList += `🔸 *${m.number}. ${m.title}*\n`;
    });
    textList += "\n💬 *Reply with movie number to view details.*";

    const sentMsg = await conn.sendMessage(from, {
      text: `*🔍 𝐏𝐔𝐏𝐈𝐋𝐕𝐈𝐃𝐄𝐎 𝑪𝑰𝑵𝑬𝑴𝑨 𝑺𝑬𝑨𝑹𝑪𝑯 🎥*\n\n${textList}\n\n> Powered by 𝙳𝙰𝚁𝙺-𝙺𝙽𝙸𝙶𝙷𝚃-𝚇𝙼𝙳`
    }, { quoted: mek });

    const movieMap = new Map();

    const listener = async (update) => {
      const msg = update.messages?.[0];
      if (!msg?.message?.extendedTextMessage) return;

      const replyText = msg.message.extendedTextMessage.text.trim();
      const repliedId = msg.message.extendedTextMessage.contextInfo?.stanzaId;

      if (replyText.toLowerCase() === "done") {
        conn.ev.off("messages.upsert", listener);
        return conn.sendMessage(from, { text: "✅ *Cancelled.*" }, { quoted: msg });
      }

      if (repliedId === sentMsg.key.id) {
        const num = parseInt(replyText);
        const selected = movieList.find(m => m.number === num);
        if (!selected) {
          return conn.sendMessage(from, { text: "*Invalid Movie Number.*" }, { quoted: msg });
        }

        await conn.sendMessage(from, { react: { text: "🎯", key: msg.key } });

        const movieUrl = `https://m-api-five.vercel.app/movie/pupilvideo/details?url=${encodeURIComponent(selected.link)}`;
        const movieRes = await axios.get(movieUrl);
        const movie = movieRes.data.result;
        
        if (!movie || !movie.dllinks?.length) {
          return conn.sendMessage(from, { text: "*No download links available.*" }, { quoted: msg });
        }

        let info =
          `🎬 *${movie.title}*\n\n` +
          `📅 *Date:* ${selected.date}\n` +
          `✍️ *Author:* ${selected.author}\n` +
          `⭐ *Labels:* ${selected.tag}\n\n` +
          `🎥 *𝑫𝒐𝒘𝒏𝒍𝒐𝒂𝒅 𝑳𝒊𝒏𝒌𝒔:* 📥\n\n`;

        movie.dllinks.forEach((d, i) => {
          info += `♦️ ${i + 1}. *${d.quality}* — ${d.size} (${d.host})\n`;
        });
        info += "\n🔢 *Reply with number to download.*";

        const movieImage = movie.ogimage || movie.image || selected.image;

        const downloadMsg = await conn.sendMessage(from, {
          image: { url: movieImage },
          caption: info
        }, { quoted: msg });
        
        movieMap.set(downloadMsg.key.id, { selected, downloads: movie.dllinks });
      }

      else if (movieMap.has(repliedId)) {
        const { selected, downloads } = movieMap.get(repliedId);
        const num = parseInt(replyText);
        const chosen = downloads[num - 1];
        if (!chosen) {
          return conn.sendMessage(from, { text: "*Invalid number.*" }, { quoted: msg });
        }

        await conn.sendMessage(from, { react: { text: "📥", key: msg.key } });

        const size = chosen.size.toLowerCase();
        const sizeGB = size.includes("gb") ? parseFloat(size) : parseFloat(size) / 1024;

        if (sizeGB > 2) {
          return conn.sendMessage(from, { text: `⚠️ *Large File (${chosen.size})*` }, { quoted: msg });
        }

        await conn.sendMessage(from, {
          document: { url: chosen.link },
          mimetype: "video/mp4",
          fileName: `${selected.title} - ${chosen.quality}.mp4`,
          caption: `🎬 *${selected.title}*\n🎥 *${chosen.quality}*\n\n> Powered by 𝙳𝙰𝚁𝙺-𝙺𝙽𝙸𝙶𝙷𝚃-𝚇𝙼𝙳`
        }, { quoted: msg });
      }
    };

    conn.ev.on("messages.upsert", listener);

  } catch (err) {
    await conn.sendMessage(from, { text: `*Error:* ${err.message}` }, { quoted: mek });
  }
});
