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
  if (request.action === 'updateProgress') {
    chrome.storage.local.get('learningProgress', function(result) {
      var progress = result.learningProgress || {};
      var key = request.wordKey;
      var now = Date.now();

      if (progress[key]) {
        var quality = request.known ? 5 : 1;
        var res = calculateNextReview(quality, progress[key].reviewCount || 0);
        progress[key].known = request.known;
        progress[key].lastReview = now;
        progress[key].nextReview = now + res.interval * 86400000;
        progress[key].reviewCount = res.reviewCount;
      } else {
        progress[key] = {
          word: request.word,
          original: request.original,
          lang: request.lang,
          level: request.level,
          known: request.known,
          lastReview: now,
          nextReview: now + 86400000,
          reviewCount: 1
        };
      }

      chrome.storage.local.set({ learningProgress: progress }, function() {
        sendResponse({ success: true });
      });
    });
    return true;
  }

  if (request.action === 'getReviewWords') {
    chrome.storage.local.get('learningProgress', function(result) {
      var progress = result.learningProgress || {};
      var now = Date.now();
      var words = [];

      Object.keys(progress).forEach(function(k) {
        var d = progress[k];
        if (d.nextReview <= now) {
          words.push({
            key: k,
            word: d.word,
            original: d.original,
            lang: d.lang,
            level: d.level,
            known: d.known,
            nextReview: d.nextReview
          });
        }
      });

      words.sort(function(a, b) { return a.nextReview - b.nextReview; });
      sendResponse({ success: true, words: words.slice(0, 10) });
    });
    return true;
  }

  if (request.action === 'getStatistics') {
    chrome.storage.local.get('learningProgress', function(result) {
      var progress = result.learningProgress || {};
      var keys = Object.keys(progress);
      var total = keys.length;
      var known = 0;
      var today = new Date().toDateString();
      var todayCount = 0;
      var weekStats = [];

      keys.forEach(function(k) {
        var p = progress[k];
        if (p.known) known++;
        if (new Date(p.lastReview).toDateString() === today) todayCount++;
      });

      for (var i = 6; i >= 0; i--) {
        var d = new Date();
        d.setDate(d.getDate() - i);
        var ds = d.toDateString();
        var cnt = 0;
        keys.forEach(function(k) {
          if (new Date(progress[k].lastReview).toDateString() === ds) cnt++;
        });
        weekStats.push({ date: d.toISOString().slice(0, 10), count: cnt });
      }

      sendResponse({
        success: true,
        stats: {
          total: total,
          known: known,
          unknown: total - known,
          masteryRate: total > 0 ? Math.round((known / total) * 100) : 0,
          todayCount: todayCount,
          weekStats: weekStats
        }
      });
    });
    return true;
  }

  if (request.action === 'clearProgress') {
    chrome.storage.local.set({ learningProgress: {} }, function() {
      sendResponse({ success: true });
    });
    return true;
  }

  if (request.action === 'exportData') {
    chrome.storage.local.get(['settings', 'learningProgress'], function(result) {
      sendResponse({
        success: true,
        data: {
          settings: result.settings || {},
          learningProgress: result.learningProgress || {},
          exportDate: new Date().toISOString()
        }
      });
    });
    return true;
  }

  if (request.action === 'importData') {
    var toSet = {};
    if (request.data.settings) toSet.settings = request.data.settings;
    if (request.data.learningProgress) toSet.learningProgress = request.data.learningProgress;

    chrome.storage.local.set(toSet, function() {
      sendResponse({ success: true });
    });
    return true;
  }
});
