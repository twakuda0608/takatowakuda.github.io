/**
 * JR Fare Rules & Special Area Data (後方互換ファサード)
 * data/rules/ 配下の 5 ファイル（network / fare-tables / distance-specials / riding-exemptions / mars-ui）を統合公開する。
 * Browser（window.JR_RULES_*）および Node.js（require('./rules/rules-*.js')）両対応。
 */
(function() {
  const loadModule = (winKey, relPath) => {
    if (typeof window !== 'undefined' && window[winKey]) {
      return window[winKey];
    }
    if (typeof require !== 'undefined') {
      try {
        return require(relPath);
      } catch (e) {}
    }
    return {};
  };

  const network = loadModule('JR_RULES_NETWORK', './rules/rules-network.js');
  const fareTables = loadModule('JR_RULES_FARE_TABLES', './rules/rules-fare-tables.js');
  const distSpecials = loadModule('JR_RULES_DISTANCE_SPECIALS', './rules/rules-distance-specials.js');
  const ridingExemptions = loadModule('JR_RULES_RIDING_EXEMPTIONS', './rules/rules-riding-exemptions.js');
  const marsUi = loadModule('JR_RULES_MARS_UI', './rules/rules-mars-ui.js');

  const FareRulesData = Object.assign(
    {},
    network,
    fareTables,
    distSpecials,
    ridingExemptions,
    marsUi
  );

  if (typeof window !== 'undefined') {
    window.JR_FARE_RULES_DATA = FareRulesData;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = FareRulesData;
  }
})();
