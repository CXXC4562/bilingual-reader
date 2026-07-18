(function() {
  'use strict';

  let settings = {
    enabled: true,
    density: 10,
    languages: ['en'],
    levels: ['高考'],
    blacklist: [],
    showPhonetic: true,
    showExample: true
  };

  let wordMap = new Map();
  let processedNodes = new WeakSet();
  let hoverCard = null;
  let currentWord = null;
  let learnedWords = {};
  let learningInProgress = false;

  var SM2_INTERVALS = [0, 1, 3, 7, 14, 30, 60, 120];

  function calculateNextReview(quality, reviewCount) {
    if (quality < 3) {
      return { interval: 1, reviewCount: 1 };
    }
    var idx = Math.min(reviewCount + 1, 7);
    return {
      interval: SM2_INTERVALS[idx] || 120,
      reviewCount: reviewCount + 1
    };
  }

  function isBlacklisted() {
    if (!settings.blacklist || settings.blacklist.length === 0) return false;
    const hostname = location.hostname.toLowerCase().replace(/^www\./, '');
    return settings.blacklist.some(site => {
      var s = site.toLowerCase().replace(/^https?:\/\//, '').split('/')[0].split(':')[0].replace(/^www\./, '');
      return hostname === s || hostname.endsWith('.' + s);
    });
  }

  async function loadSettings() {
    try {
      const result = await chrome.storage.local.get(['settings', 'learnedWords']);
      if (result.settings) {
        settings = { ...settings, ...result.settings };
      }
      learnedWords = result.learnedWords || {};
    } catch (e) {
      console.log('使用默认设置');
    }
    buildWordMap();
  }

  function loadLearnedWordsIntoMap() {
    Object.keys(learnedWords).forEach(function(zh) {
      if (zh.length < 2) return;
      if (wordMap.has(zh)) return;
      var w = learnedWords[zh];
      wordMap.set(zh, [{
        zh: w.zh,
        display: w.en,
        phonetic: w.phonetic || '',
        def: w.def || '',
        pos: w.pos || '',
        example: w.example || '',
        exampleZh: w.exampleZh || '',
        lang: 'en',
        level: 'learned'
      }]);
    });
  }

  var LEVEL_ORDER = {
    '高考': 1, '四级': 2, '六级': 3, '考研': 4, '托福': 5, '雅思': 6, 'GRE': 7,
    'JLPT N5': 1, 'JLPT N4': 2, 'JLPT N3': 3, 'JLPT N2': 4, 'JLPT N1': 5
  };

  function buildWordMap() {
    wordMap.clear();
    if (typeof WORD_DATABASE === 'undefined') return;

    var collected = {};

    settings.languages.forEach(lang => {
      if (WORD_DATABASE[lang]) {
        settings.levels.forEach(level => {
          if (WORD_DATABASE[lang][level]) {
            WORD_DATABASE[lang][level].forEach(word => {
              const key = word.zh;
              if (key.length < 2) return;
              const displayWord = lang === 'ja' ? word.ja : word.en;
              const entry = { 
                zh: word.zh, 
                display: displayWord, 
                phonetic: word.phonetic || word.romaji || '', 
                def: word.def || '', 
                pos: word.pos || '', 
                example: word.example || '', 
                exampleZh: word.exampleZh || '', 
                lang, 
                level 
              };
              if (!collected[key]) collected[key] = [];
              collected[key].push(entry);
            });
          }
        });
      }
    });

    Object.keys(collected).forEach(key => {
      var entries = collected[key];
      var byLang = {};
      entries.forEach(function(e) {
        if (!byLang[e.lang]) byLang[e.lang] = [];
        byLang[e.lang].push(e);
      });
      var filtered = [];
      Object.keys(byLang).forEach(function(lang) {
        var langEntries = byLang[lang];
        var minPri = Math.min.apply(null, langEntries.map(function(e) {
          return LEVEL_ORDER[e.level] || 99;
        }));
        langEntries.forEach(function(e) {
          if ((LEVEL_ORDER[e.level] || 99) === minPri) filtered.push(e);
        });
      });
      wordMap.set(key, filtered);
    });
  }

  function pickRandomEntry(entries) {
    return entries[Math.floor(Math.random() * entries.length)];
  }

  function shouldReplace() {
    return settings.enabled && wordMap.size > 0 && !isBlacklisted();
  }

  var CJK_RE = /[\u4e00-\u9fff]/;

  function shouldReplaceThisWord() {
    return Math.random() < (settings.density / 100);
  }

  function processTextNode(textNode) {
    if (!shouldReplace()) return;
    if (processedNodes.has(textNode)) return;
    if (!textNode.nodeValue.trim()) return;

    const text = textNode.nodeValue;
    if (!CJK_RE.test(text)) return;

    const matches = [];

    wordMap.forEach((entries, chinese) => {
      if (text.includes(chinese) && shouldReplaceThisWord()) {
        const index = text.indexOf(chinese);
        if (index !== -1) {
          const wordData = pickRandomEntry(entries);
          matches.push({ chinese, wordData, index, length: chinese.length });
        }
      }
    });

    if (matches.length === 0) return;

    matches.sort((a, b) => {
      if (a.index !== b.index) return a.index - b.index;
      return b.length - a.length;
    });

    const replacements = [];
    let lastEnd = 0;
    matches.forEach(m => {
      if (m.index >= lastEnd) {
        replacements.push(m);
        lastEnd = m.index + m.length;
      }
    });

    const fragment = document.createDocumentFragment();
    let lastIndex = 0;
    const newNodes = [];

    replacements.forEach(({ chinese, wordData, index }) => {
      if (index > lastIndex) {
        const tn = document.createTextNode(text.slice(lastIndex, index));
        newNodes.push(tn);
        fragment.appendChild(tn);
      }

      const span = document.createElement('span');
      span.className = 'bilingual-replaced';
      span.dataset.original = chinese;
      span.dataset.word = wordData.display;
      span.dataset.phonetic = wordData.phonetic;
      span.dataset.def = wordData.def;
      span.dataset.pos = wordData.pos;
      span.dataset.example = wordData.example;
      span.dataset.exampleZh = wordData.exampleZh;
      span.dataset.level = wordData.level;
      span.dataset.lang = wordData.lang;

      span.textContent = wordData.display;

      fragment.appendChild(span);
      lastIndex = index + chinese.length;
    });

    if (lastIndex < text.length) {
      const tn = document.createTextNode(text.slice(lastIndex));
      newNodes.push(tn);
      fragment.appendChild(tn);
    }

    if (replacements.length > 0) {
      newNodes.forEach(n => processedNodes.add(n));
      textNode.parentNode.replaceChild(fragment, textNode);
      processedNodes.add(textNode);
    }
  }

  const BATCH_SIZE = 50;

  const SKIP_TAGS = ['SCRIPT', 'STYLE', 'TEXTAREA', 'INPUT', 'CODE', 'PRE', 'IFRAME'];

  function processElement(element) {
    if (SKIP_TAGS.includes(element.tagName)) return;
    if (element.classList && element.classList.contains('bilingual-replaced')) return;
    if (element.classList && element.classList.contains('bilingual-hover-card')) return;
    if (!shouldReplace()) return;

    const walker = document.createTreeWalker(
      element,
      NodeFilter.SHOW_TEXT,
      {
        acceptNode(node) {
          const parent = node.parentElement;
          if (!parent) return NodeFilter.FILTER_REJECT;
          if (parent.closest('script,style,textarea,input,code,pre,iframe')) return NodeFilter.FILTER_REJECT;
          if (parent.closest('.bilingual-replaced, .bilingual-hover-card')) return NodeFilter.FILTER_REJECT;
          return NodeFilter.FILTER_ACCEPT;
        }
      },
      false
    );

    const textNodes = [];
    let node;
    while (node = walker.nextNode()) {
      textNodes.push(node);
    }

    processBatch(textNodes, 0);
  }

  function processBatch(nodes, startIndex) {
    const endIndex = Math.min(startIndex + BATCH_SIZE, nodes.length);
    
    for (let i = startIndex; i < endIndex; i++) {
      processTextNode(nodes[i]);
    }

    if (endIndex < nodes.length) {
      const next = endIndex;
      scheduleIdle(() => processBatch(nodes, next));
    }
  }

  function scheduleIdle(fn) {
    if (typeof requestIdleCallback !== 'undefined') {
      requestIdleCallback(fn, { timeout: 200 });
    } else {
      setTimeout(fn, 16);
    }
  }

  function createHoverCard() {
    if (hoverCard) return hoverCard;

    hoverCard = document.createElement('div');
    hoverCard.className = 'bilingual-hover-card';
    hoverCard.innerHTML = `
      <div class="bilingual-card-header">
        <span class="bilingual-word"></span>
        <span class="bilingual-level"></span>
        <button class="bilingual-btn-speak" title="朗读">🔊</button>
      </div>
      <div class="bilingual-phonetic"></div>
      <div class="bilingual-definition"></div>
      <div class="bilingual-example">
        <div class="bilingual-example-en"></div>
        <div class="bilingual-example-zh"></div>
      </div>
      <div class="bilingual-card-actions">
        <button class="bilingual-btn-know">✓ 认识了</button>
        <button class="bilingual-btn-unknown">✗ 还不会</button>
      </div>
    `;

    document.body.appendChild(hoverCard);

    hoverCard.querySelector('.bilingual-btn-speak').addEventListener('click', function(e) {
      e.stopPropagation();
      if (!currentWord) return;
      var u = new SpeechSynthesisUtterance(currentWord.word);
      u.lang = currentWord.lang === 'ja' ? 'ja-JP' : 'en-US';
      u.rate = 0.9;
      speechSynthesis.cancel();
      speechSynthesis.speak(u);
    });

    hoverCard.querySelector('.bilingual-btn-know').addEventListener('click', () => {
      markWordAsKnown(currentWord);
      hideHoverCard();
    });

    hoverCard.querySelector('.bilingual-btn-unknown').addEventListener('click', () => {
      markWordAsUnknown(currentWord);
      hideHoverCard();
    });

    attachCardListeners();

    return hoverCard;
  }

  function showHoverCard(element, event) {
    const card = createHoverCard();
    currentWord = {
      word: element.dataset.word,
      original: element.dataset.original,
      phonetic: element.dataset.phonetic,
      def: element.dataset.def,
      pos: element.dataset.pos,
      example: element.dataset.example,
      exampleZh: element.dataset.exampleZh,
      level: element.dataset.level,
      lang: element.dataset.lang
    };

    card.querySelector('.bilingual-word').textContent = element.dataset.word;
    card.querySelector('.bilingual-level').textContent = element.dataset.level;
    
    const phoneticEl = card.querySelector('.bilingual-phonetic');
    if (settings.showPhonetic && element.dataset.phonetic) {
      phoneticEl.textContent = element.dataset.phonetic;
      phoneticEl.style.display = 'block';
    } else {
      phoneticEl.style.display = 'none';
    }
    
    card.querySelector('.bilingual-definition').textContent = 
      `${element.dataset.pos} ${element.dataset.def}`.trim();
    
    const exampleEl = card.querySelector('.bilingual-example');
    if (settings.showExample && element.dataset.example) {
      card.querySelector('.bilingual-example-en').textContent = element.dataset.example;
      card.querySelector('.bilingual-example-zh').textContent = element.dataset.exampleZh;
      exampleEl.style.display = 'block';
    } else {
      exampleEl.style.display = 'none';
    }

    const rect = element.getBoundingClientRect();
    card.style.display = 'block';
    card.style.left = `${rect.left + window.scrollX}px`;
    card.style.top = `${rect.bottom + window.scrollY + 8}px`;

    const cardRect = card.getBoundingClientRect();
    if (cardRect.right > window.innerWidth) {
      card.style.left = `${window.innerWidth - cardRect.width - 16}px`;
    }
    if (cardRect.bottom > window.innerHeight) {
      card.style.top = `${rect.top + window.scrollY - cardRect.height - 8}px`;
    }
  }

  function hideHoverCard() {
    if (hoverCard) {
      hoverCard.style.display = 'none';
    }
    currentWord = null;
  }

  async function markWordAsKnown(wordData) {
    if (!wordData) return;
    
    try {
      const result = await chrome.storage.local.get('learningProgress');
      const progress = result.learningProgress || {};
      const key = `${wordData.lang}_${wordData.word}`;
      const existing = progress[key];
      var res = calculateNextReview(5, existing ? existing.reviewCount || 0 : 0);
      
      progress[key] = {
        word: wordData.word,
        original: wordData.original,
        lang: wordData.lang,
        level: wordData.level,
        known: true,
        lastReview: Date.now(),
        nextReview: Date.now() + res.interval * 86400000,
        reviewCount: res.reviewCount
      };
      
      await chrome.storage.local.set({ learningProgress: progress });
    } catch (e) {
      console.error('保存学习记录失败:', e);
    }
  }

  async function markWordAsUnknown(wordData) {
    if (!wordData) return;
    
    try {
      const result = await chrome.storage.local.get('learningProgress');
      const progress = result.learningProgress || {};
      const key = `${wordData.lang}_${wordData.word}`;
      const existing = progress[key];
      var res = calculateNextReview(1, existing ? existing.reviewCount || 0 : 0);
      
      progress[key] = {
        word: wordData.word,
        original: wordData.original,
        lang: wordData.lang,
        level: wordData.level,
        known: false,
        lastReview: Date.now(),
        nextReview: Date.now() + res.interval * 86400000,
        reviewCount: res.reviewCount
      };
      
      await chrome.storage.local.set({ learningProgress: progress });
    } catch (e) {
      console.error('保存学习记录失败:', e);
    }
  }

  let hoverTimeout = null;

  function initEventListeners() {
    document.addEventListener('mouseover', (e) => {
      const target = e.target.closest('.bilingual-replaced');
      if (target) {
        if (hoverTimeout) {
          clearTimeout(hoverTimeout);
          hoverTimeout = null;
        }
        showHoverCard(target, e);
      }
    });

    document.addEventListener('mouseout', (e) => {
      const target = e.target.closest('.bilingual-replaced');
      if (target) {
        hoverTimeout = setTimeout(() => {
          if (hoverCard && !hoverCard.matches(':hover')) {
            hideHoverCard();
          }
          hoverTimeout = null;
        }, 300);
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && hoverCard && hoverCard.style.display === 'block') {
        hideHoverCard();
      }
    });

    document.addEventListener('click', (e) => {
      if (hoverCard && hoverCard.style.display === 'block') {
        if (!e.target.closest('.bilingual-hover-card') && !e.target.closest('.bilingual-replaced')) {
          hideHoverCard();
        }
      }
    });
  }

  function attachCardListeners() {
    if (!hoverCard || hoverCard._listenersAttached) return;
    hoverCard._listenersAttached = true;

    hoverCard.addEventListener('mouseenter', () => {
      if (hoverTimeout) {
        clearTimeout(hoverTimeout);
        hoverTimeout = null;
      }
    });

    hoverCard.addEventListener('mouseleave', () => {
      hoverTimeout = setTimeout(() => {
        hideHoverCard();
        hoverTimeout = null;
      }, 300);
    });
  }

  let mutationQueue = [];
  let mutationTimer = null;

  function observeDOMChanges() {
    const observer = new MutationObserver((mutations) => {
      mutations.forEach((mutation) => {
        if (mutation.type === 'childList') {
          mutation.addedNodes.forEach((node) => {
            if (node.nodeType === Node.ELEMENT_NODE) {
              if (node.classList && (node.classList.contains('bilingual-replaced') || node.classList.contains('bilingual-hover-card'))) return;
              if (node.closest && node.closest('.bilingual-replaced, .bilingual-hover-card')) return;
              mutationQueue.push({ type: 'element', node });
            } else if (node.nodeType === Node.TEXT_NODE) {
              if (node.parentElement && node.parentElement.closest('.bilingual-replaced, .bilingual-hover-card')) return;
              mutationQueue.push({ type: 'text', node });
            }
          });
        }
      });

      if (mutationTimer) clearTimeout(mutationTimer);
      mutationTimer = setTimeout(flushMutationQueue, 150);
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true
    });
  }

  function flushMutationQueue() {
    const queue = mutationQueue;
    mutationQueue = [];
    mutationTimer = null;

    queue.forEach(({ type, node }) => {
      if (!node.isConnected) return;
      if (type === 'element') {
        processElement(node);
      } else {
        processTextNode(node);
      }
    });
  }

  function restoreAllOriginals() {
    document.querySelectorAll('.bilingual-replaced').forEach(el => {
      const original = el.dataset.original;
      const textNode = document.createTextNode(original);
      el.parentNode.replaceChild(textNode, el);
    });
  }

  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === 'toggle') {
      settings.enabled = request.enabled;
      if (!settings.enabled) {
        restoreAllOriginals();
      } else {
        processElement(document.body);
      }
      sendResponse({ success: true });
    } else if (request.action === 'updateSettings') {
      settings = { ...settings, ...request.settings };
      buildWordMap();
      restoreAllOriginals();
      if (settings.enabled) {
        processElement(document.body);
      }
      sendResponse({ success: true });
    } else if (request.action === 'getStatus') {
      sendResponse({
        enabled: settings.enabled,
        wordCount: wordMap.size,
        replacedCount: document.querySelectorAll('.bilingual-replaced').length
      });
    }
    return true;
  });

  function extractCandidateWords() {
    var counts = {};
    var walker = document.createTreeWalker(
      document.body,
      NodeFilter.SHOW_TEXT,
      {
        acceptNode(node) {
          var parent = node.parentElement;
          if (!parent) return NodeFilter.FILTER_REJECT;
          if (parent.closest('script,style,textarea,input,code,pre,iframe')) return NodeFilter.FILTER_REJECT;
          if (parent.closest('.bilingual-replaced, .bilingual-hover-card')) return NodeFilter.FILTER_REJECT;
          if (!CJK_RE.test(node.nodeValue)) return NodeFilter.FILTER_REJECT;
          return NodeFilter.FILTER_ACCEPT;
        }
      },
      false
    );

    var node;
    while (node = walker.nextNode()) {
      var text = node.nodeValue;
      var chineseRuns = text.match(/[\u4e00-\u9fff]+/g) || [];
      chineseRuns.forEach(function(run) {
        for (var len = 2; len <= 4 && len <= run.length; len++) {
          for (var i = 0; i <= run.length - len; i++) {
            var candidate = run.substr(i, len);
            if (!wordMap.has(candidate) && !counts[candidate]) {
              counts[candidate] = 0;
            }
            if (!wordMap.has(candidate)) counts[candidate]++;
          }
        }
      });
    }

    var sorted = Object.keys(counts)
      .filter(function(w) { return counts[w] >= 2; })
      .sort(function(a, b) { return counts[b] - counts[a]; })
      .slice(0, 15);

    return sorted;
  }

  function learnNewWords() {
    if (learningInProgress || !settings.enabled || !shouldReplace()) return;
    learningInProgress = true;

    var candidates = extractCandidateWords();
    if (candidates.length === 0) {
      learningInProgress = false;
      return;
    }

    chrome.runtime.sendMessage(
      { action: 'translateBatch', words: candidates },
      function(response) {
        if (response && response.results) {
          var newCount = 0;
          Object.keys(response.results).forEach(function(zh) {
            var en = response.results[zh];
            if (en && !wordMap.has(zh)) {
              learnedWords[zh] = {
                zh: zh, en: en, phonetic: '', pos: '', def: en,
                example: '', exampleZh: '', lang: 'en', level: 'learned'
              };
              wordMap.set(zh, [{
                zh: zh, display: en, phonetic: '', def: en, pos: '',
                example: '', exampleZh: '', lang: 'en', level: 'learned'
              }]);
              newCount++;
            }
          });
          if (newCount > 0) {
            processElement(document.body);
          }
        }
        learningInProgress = false;
      }
    );
  }

  async function init() {
    await loadSettings();
    loadLearnedWordsIntoMap();
    initEventListeners();
    observeDOMChanges();
    if (settings.enabled) {
      processElement(document.body);
      setTimeout(learnNewWords, 2000);
    }

    var lastUrl = location.href;
    setInterval(function() {
      if (location.href !== lastUrl) {
        lastUrl = location.href;
        if (settings.enabled && !learningInProgress) {
          setTimeout(learnNewWords, 2000);
        }
      }
    }, 5000);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
