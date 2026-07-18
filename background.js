chrome.runtime.onInstalled.addListener(function() {
  chrome.storage.local.get('settings', function(result) {
    if (!result.settings) {
      chrome.storage.local.set({
        settings: {
          enabled: true,
          density: 10,
          languages: ['en'],
          levels: ['高考'],
          blacklist: [],
          showPhonetic: true,
          showExample: true
        }
      });
    }
  });
  chrome.storage.local.get('learningProgress', function(result) {
    if (!result.learningProgress) {
      chrome.storage.local.set({ learningProgress: {} });
    }
  });
});

chrome.runtime.onMessage.addListener(function(request, sender, sendResponse) {
  if (request.action === 'translateBatch') {
    var words = request.words || [];
    var results = {};
    var done = 0;
    var total = words.length;

    if (total === 0) { sendResponse({ success: true, results: {} }); return; }

    words.forEach(function(word) {
      var url = 'https://api.mymemory.translated.net/get?q=' + encodeURIComponent(word) + '&langpair=zh|en';
      fetch(url)
        .then(function(r) { return r.json(); })
        .then(function(data) {
          var translated = (data.responseData && data.responseData.translatedText) || '';
          translated = translated.trim().toLowerCase().replace(/^the\s+/, '');
          if (translated && translated.length > 1 && translated.length < 30 && !/^\d+$/.test(translated)) {
            results[word] = translated;
          }
          done++;
          if (done === total) {
            chrome.storage.local.get('learnedWords', function(res) {
              var learned = res.learnedWords || {};
              Object.keys(results).forEach(function(k) {
                if (!learned[k]) {
                  learned[k] = {
                    zh: k,
                    en: results[k],
                    phonetic: '',
                    pos: '',
                    def: results[k],
                    example: '',
                    exampleZh: '',
                    lang: 'en',
                    level: 'learned'
                  };
                }
              });
              chrome.storage.local.set({ learnedWords: learned }, function() {
                sendResponse({ success: true, results: results });
              });
            });
          }
        })
        .catch(function() {
          done++;
          if (done === total) {
            sendResponse({ success: true, results: results });
          }
        });
    });

    return true;
  }
});
