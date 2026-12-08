/**
 * 2026 珠三角电商税务风险与补税敞口测算引擎
 * 依据：《互联网平台企业涉税信息报送规定》（国务院令第810号）、
 *       税务总局2025年第15号公告、增值税小规模1%延续至2027年底政策、
 *       小微企业300万所得税优惠及《税收征管法》滞纳金/罚款规定。
 */
(function (global) {
  "use strict";

  var CATEGORY_META = {
    apparel: {
      label: "女装 / 服饰鞋帽",
      grossMargin: 0.42,
      netMargin: 0.08,
      defaultReturn: 38,
      industryTip: "服饰类目退货率高、广州十三行/沙河及虎门面辅料档口普遍无票采购，极易出现“平台账面流水虚高 + 无票成本无法税前扣除”双重夹击。"
    },
    beauty: {
      label: "美妆护肤 / 个护",
      grossMargin: 0.55,
      netMargin: 0.12,
      defaultReturn: 15,
      industryTip: "美妆护肤毛利高，抖音/小红书达人佣金、KOC种草寄拍与投流费用大，若缺少合规发票，极易在查账时触碰企业所得税300万断崖（5%直跳25%）。"
    },
    electronics: {
      label: "3C数码 / 配件",
      grossMargin: 0.30,
      netMargin: 0.07,
      defaultReturn: 12,
      industryTip: "深圳/东莞3C配件单品货值高、流水大，极易突破500万强制升一般纳税人红线；华强北及周边配件无票拿货会直接拉爆13%增值税税负。"
    },
    furniture: {
      label: "家居 / 家具家纺",
      grossMargin: 0.38,
      netMargin: 0.09,
      defaultReturn: 10,
      industryTip: "佛山顺德/龙江家具客单价高，大件专线物流、上门安装费及上游板材五金常缺正规发票，且私户收定金/尾款比例偏高，是稽查高发区。"
    },
    appliance: {
      label: "小家电 / 灯饰五金",
      grossMargin: 0.34,
      netMargin: 0.08,
      defaultReturn: 12,
      industryTip: "顺德/中山古镇/小榄小家电与灯饰工贸一体特征明显，常存在1688对公流水+微信收货款双轨账，以及模具/零配件无票采购痛点。"
    },
    food: {
      label: "食品生鲜 / 保健品",
      grossMargin: 0.36,
      netMargin: 0.08,
      defaultReturn: 8,
      industryTip: "食品/农副产品直播易误判免税政策边界（初加工与深加工税率不同），且生鲜损耗与无票农产收购凭证不规范极易引发纳税调增。"
    },
    general: {
      label: "日用百货 / 箱包宠物",
      grossMargin: 0.38,
      netMargin: 0.09,
      defaultReturn: 14,
      industryTip: "百货/花都箱包/宠物用品SKU繁杂、多店铺货普遍，常见进销存账实不符及1688/档口拿货无专票问题。"
    }
  };

  function clamp(num, min, max) {
    return Math.min(Math.max(Number(num) || 0, min), max);
  }

  function round1(n) {
    return Math.round(n * 10) / 10;
  }

  function calculateRisk(input) {
    var cat = CATEGORY_META[input.category] || CATEGORY_META.general;
    var city = input.city || "广州";
    var platforms = Array.isArray(input.platforms) && input.platforms.length ? input.platforms : ["抖音小店"];
    var taxpayerType = input.taxpayerType || "small"; // small | general | individual
    var annualGmv = clamp(input.annualGmv, 10, 50000); // 万元
    var declaredRevenue = clamp(input.declaredRevenue, 0, annualGmv * 1.2);
    var returnRate = clamp(input.returnRate, 0, 75);
    var brushRate = clamp(input.brushRate, 0, 50);
    var noInvoiceCostRate = clamp(input.noInvoiceCostRate, 0, 95);
    var privateIncome = clamp(input.privateIncome, 0, annualGmv);
    var splitMode = input.splitMode || "single"; // single | medium | heavy
    var years = clamp(input.years, 1, 5);

    // 1. 平台报送口径与真实口径测算
    // 国务院810号令：平台按季报送扣除正常退款后的交易额，但刷单未有效举证前仍含在平台报送流水中
    var platformReportedSales = annualGmv * Math.max(0.15, 1 - returnRate / 100);
    var brushSales = annualGmv * (brushRate / 100);
    var totalTaxableExposureSales = platformReportedSales + privateIncome;
    var platformGap = Math.max(0, platformReportedSales - declaredRevenue);
    var totalUnreportedSales = platformGap + privateIncome;
    var gapRatio = platformReportedSales > 0 ? platformGap / platformReportedSales : 0;

    // 2. 增值税（单年）补缴敞口估算
    var vatLow = 0;
    var vatHigh = 0;
    var crossed500 = (taxpayerType === "small" || taxpayerType === "individual") && totalTaxableExposureSales > 500;
    var over500Amount = crossed500 ? Math.max(0, totalTaxableExposureSales - 500) : 0;

    if (taxpayerType === "general") {
      // 一般纳税人（13%）：未申报部分按有效税负补税；无票采购比例越高，可抵扣进项越少
      var deductibleCostRatio = (1 - cat.grossMargin) * (1 - noInvoiceCostRate / 100);
      var effectiveVatRateLow = 0.13 * Math.max(0.35, 1 - deductibleCostRatio);
      var effectiveVatRateHigh = 0.13 * Math.max(0.60, 1 - deductibleCostRatio * 0.5);
      vatLow = (totalUnreportedSales / 1.13) * effectiveVatRateLow;
      vatHigh = (totalUnreportedSales / 1.13) * effectiveVatRateHigh;
      // 刷单若已申报但缺证据链不重复计，若未申报已含在 platformGap 中
    } else {
      // 小规模纳税人（1%优惠至2027年底，超500万强制升一般纳税人逾期按13%无进项全额征税）
      if (crossed500) {
        var under500Unreported = Math.min(totalUnreportedSales, 500);
        // 低估：争取部分进项核实或分阶段认定；高估：超500万部分全额按13%无进项补缴
        vatLow = (under500Unreported / 1.01) * 0.01 + (over500Amount / 1.13) * 0.13 * 0.55;
        vatHigh = (under500Unreported / 1.03) * 0.03 + (over500Amount / 1.13) * 0.13;
      } else {
        vatLow = (totalUnreportedSales / 1.01) * 0.01;
        vatHigh = (totalUnreportedSales / 1.03) * 0.03;
      }
      // 多主体拆分且合并超500万，风险权重上浮
      if (splitMode !== "single" && totalTaxableExposureSales > 500) {
        vatLow = Math.max(vatLow, (over500Amount / 1.13) * 0.13 * 0.65);
      }
    }

    // 3. 企业所得税 / 经营所得税（单年）敞口估算
    var estTotalCost = totalTaxableExposureSales * (1 - cat.grossMargin);
    var noInvoiceCostAmt = estTotalCost * (noInvoiceCostRate / 100);
    // 实务中被认定无合规凭证无法税前扣除的纳税调增估算（低估30%，高估65%）
    var taxableProfitBase = totalTaxableExposureSales * cat.netMargin;
    var adjustedProfitLow = taxableProfitBase + noInvoiceCostAmt * 0.28 + totalUnreportedSales * cat.netMargin * 0.5;
    var adjustedProfitHigh = taxableProfitBase + noInvoiceCostAmt * 0.60 + brushSales * 0.35;
    // 剔除已申报利润基数（粗略估算企业原本已交少量企税）
    var alreadyTaxedProfit = declaredRevenue * Math.min(cat.netMargin, 0.04);
    var netAddProfitLow = Math.max(0, adjustedProfitLow - alreadyTaxedProfit);
    var netAddProfitHigh = Math.max(0, adjustedProfitHigh - alreadyTaxedProfit);

    var citLow = 0;
    var citHigh = 0;
    var hit300Cliff = false;

    if (taxpayerType === "individual") {
      // 个体户经营所得（核定取消趋势下查账征收 5%~35% 超额累进，综合有效税负约 8%~18%）
      citLow = netAddProfitLow * 0.08;
      citHigh = netAddProfitHigh * 0.18;
    } else {
      // 有限公司：年应纳税所得额 ≤ 300 万按 5%，超 300 万全额按 25%（300万断崖！）
      var rateLow = adjustedProfitLow > 300 ? 0.15 : 0.05;
      var rateHigh = adjustedProfitHigh > 300 ? 0.25 : 0.05;
      if (adjustedProfitHigh > 300) {
        hit300Cliff = true;
      }
      citLow = netAddProfitLow * rateLow;
      citHigh = netAddProfitHigh * rateHigh;
    }

    // 4. 私户收款股东分红个税风险（有限公司适用 20% 股息红利个税）
    var pitLow = 0;
    var pitHigh = 0;
    if (privateIncome > 0 && taxpayerType !== "individual") {
      // 低估：举证50%用于经营成本，其余按20%分红；高估：全额视同股东分红按20%补个税
      pitLow = privateIncome * 0.10;
      pitHigh = privateIncome * 0.20;
    }

    // 5. 合计本金（按核查年限放大，但设置合理上限不超过总GMV*years的45%）
    var yearlyLow = vatLow + citLow + pitLow;
    var yearlyHigh = vatHigh + citHigh + pitHigh;
    var capMax = totalTaxableExposureSales * years * 0.48;

    var principalLow = Math.min(yearlyLow * years, capMax * 0.7);
    var principalHigh = Math.min(Math.max(yearlyHigh * years, principalLow * 1.25), capMax);

    // 6. 滞纳金估算（每日万分之五 = 年化 18.25%，按平均滞纳期 years * 0.5 年计算）
    var lateFeeFactor = 0.1825 * (years * 0.5);
    var lateFeeLow = principalLow * lateFeeFactor * 0.75;
    var lateFeeHigh = principalHigh * lateFeeFactor;

    // 7. 行政罚款风险参考（《税收征管法》第63条：构成偷税处 0.5 倍~5 倍，页面保守展示 0.5 倍起算警戒线）
    var fineMinRef = principalLow * 0.5;

    // 总财务冲击（本金 + 滞纳金，不含0.5~5倍罚款）
    var totalImpactLow = principalLow + lateFeeLow;
    var totalImpactHigh = principalHigh + lateFeeHigh;

    // 合规重构后预计可合法压降风险额度（自查补报免罚款 + 刷单退货证据链 + 合法进项与主体架构优化，约压降 55%~75%）
    var saveLow = totalImpactLow * 0.55;
    var saveHigh = totalImpactHigh * 0.75;

    // 8. 风险得分计算（0~100）
    var score = 18;
    // 平台申报差额权重（最高30分）
    if (gapRatio > 0.5) score += 30;
    else if (gapRatio > 0.25) score += 22;
    else if (gapRatio > 0.1) score += 12;

    // 500万强制升一般人红线（最高18分）
    if (crossed500) score += 18;
    else if ((taxpayerType === "small" || taxpayerType === "individual") && totalTaxableExposureSales > 400) score += 10;

    // 无票采购权重（最高16分）
    if (noInvoiceCostRate >= 50) score += 16;
    else if (noInvoiceCostRate >= 25) score += 10;
    else if (noInvoiceCostRate >= 10) score += 5;

    // 私户收款权重（最高18分）
    if (privateIncome >= 100 || (totalTaxableExposureSales > 0 && privateIncome / totalTaxableExposureSales >= 0.2)) score += 18;
    else if (privateIncome >= 20) score += 11;
    else if (privateIncome > 0) score += 5;

    // 多主体拆分 & 刷单权重（最高14分）
    if (splitMode === "heavy") score += 12;
    else if (splitMode === "medium") score += 7;
    if (brushRate >= 15) score += 8;
    else if (brushRate >= 5) score += 4;

    score = Math.min(98, Math.max(15, Math.round(score)));

    var level = "low";
    var levelText = "中低风险 · 建议提前规范";
    var levelBadge = "可控预警";
    if (score >= 75) {
      level = "high";
      levelText = "极高稽查风险 · 建议立即体检";
      levelBadge = "高危红灯";
    } else if (score >= 50) {
      level = "medium";
      levelText = "中高税务风险 · 存在明显比对预警";
      levelBadge = "中危橙灯";
    }

    // 9. 五大维度动态诊断明细
    var checks = [];

    // Check 1: 平台报送数据比对
    checks.push({
      title: "平台涉税报送比对（国务院810号令）",
      status: gapRatio > 0.25 ? "danger" : (gapRatio > 0.08 ? "warn" : "safe"),
      tag: gapRatio > 0.25 ? "高危预警" : (gapRatio > 0.08 ? "存在差额" : "基本匹配"),
      summary: gapRatio > 0.08
        ? "您的" + platforms.slice(0, 3).join("/") + "等平台扣除退货后预估流水约 " + round1(platformReportedSales) + " 万，与实际申报收入 " + round1(declaredRevenue) + " 万存在约 " + round1(platformGap) + " 万/年差额，季度数据报送后极易触发税务预警短信。"
        : "平台账面流水与申报收入差额较小，重点关注跨平台合并申报与跨期确认收入规范。"
    });

    // Check 2: 500万红线 / 多主体拆分
    var splitWarn = splitMode !== "single";
    checks.push({
      title: "500万强升一般纳税人 & 多主体关联",
      status: (crossed500 || splitMode === "heavy") ? "danger" : (splitWarn || totalTaxableExposureSales > 400 ? "warn" : "safe"),
      tag: crossed500 ? "已破500万红线" : (splitMode === "heavy" ? "恶意拆分高危" : (splitWarn ? "关联穿透预警" : "主体健康")),
      summary: crossed500
        ? "您的连续12个月实际体量约 " + round1(totalTaxableExposureSales) + " 万，已超小规模500万红线！若逾期未升一般纳税人，超额部分依法面临按13%且不得抵扣进项税额补税。"
        : (splitWarn
          ? "使用亲友/员工挂名多个体户分流同一仓库、同一IP或同一品牌流水，已被金税四期列为重点穿透指标，建议重构合法供应链与业务分账架构。"
          : "当前未触发500万红线，但在突破400万前务必提前3个月规划进项与主体架构，避免被动升一般人。")
    });

    // Check 3: 无票采购 & 300万企税断崖
    checks.push({
      title: "上游无票采购 & 300万企税断崖",
      status: (noInvoiceCostRate >= 35 || hit300Cliff) ? "danger" : (noInvoiceCostRate >= 15 ? "warn" : "safe"),
      tag: hit300Cliff ? "触发25%断崖" : (noInvoiceCostRate >= 35 ? "成本缺口严重" : (noInvoiceCostRate >= 15 ? "局部缺票" : "进项较规范")),
      summary: "您有约 " + noInvoiceCostRate + "% 采购无法取得专票/合规成本票（约 " + round1(noInvoiceCostAmt) + " 万/年），稽查时可能被纳税调增。" +
        (hit300Cliff ? "调增后利润将突破小微300万红线，企业所得税直接由5%跳升至全额25%！" : "建议通过供应链合规开票、自然人代开规范及合理费用入账合法补足成本。")
    });

    // Check 4: 私户收款与个税分红
    checks.push({
      title: "个人微信 / 私卡收款（账外资金风险）",
      status: privateIncome >= 50 ? "danger" : (privateIncome > 0 ? "warn" : "safe"),
      tag: privateIncome >= 50 ? "隐匿收入高危" : (privateIncome > 0 ? "公私混用" : "资金规范"),
      summary: privateIncome > 0
        ? "年约 " + round1(privateIncome) + " 万货款未入对公账户，银行大额异常与银税联网下极易被定性为隐匿收入；除补增值税/企税外，有限公司还面临20%股东分红个税及0.5~5倍罚款风险。"
        : "资金全部走对公账户结算，大幅降低了银行流水穿透与定性偷税的核心风险。"
    });

    // Check 5: 刷单与高退货证据链
    checks.push({
      title: "刷单补单 & 高退货账务举证",
      status: brushRate >= 10 ? "danger" : (brushRate > 0 || returnRate >= 30 ? "warn" : "safe"),
      tag: brushRate >= 10 ? "虚增流水高危" : (brushRate > 0 ? "需补证据链" : "流水干净"),
      summary: (brushRate > 0
        ? "约 " + brushRate + "%（约 " + round1(brushSales) + " 万/年）刷单流水若无完整资金回流、真实空包/物流底单与台账佐证，税务机关默认按真实销售全额征税。"
        : "无明显刷单风险。") + " " + cat.industryTip
    });

    // 生成专属报告编号（便于老板发给销售一眼定位）
    var reportId = "ZSJ-" + String(Date.now()).slice(-6);

    // 生成一键发给顾问的极简诊断摘要文本
    var summaryText = [
      "【2026珠三角电商税务体检摘要｜编号：" + reportId + "】",
      "• 城市/品类：" + city + "｜" + cat.label,
      "• 经营平台：" + platforms.join("、"),
      "• 纳税身份：" + (taxpayerType === "general" ? "一般纳税人" : taxpayerType === "individual" ? "个体工商户" : "小规模纳税人"),
      "• 账面年GMV：" + annualGmv + "万｜已申报：" + declaredRevenue + "万｜私户收款：" + privateIncome + "万",
      "• 退货率：" + returnRate + "%｜刷单：" + brushRate + "%｜无票采购：" + noInvoiceCostRate + "%",
      "• 综合风险分：" + score + "分（" + levelBadge + "）",
      "• 预估" + years + "年补税+滞纳金敞口：" + round1(totalImpactLow) + "万 ~ " + round1(totalImpactHigh) + "万",
      "希望领取针对我司情况的《合规降税整改方案》！"
    ].join("\n");

    return {
      reportId: reportId,
      city: city,
      platforms: platforms,
      categoryLabel: cat.label,
      taxpayerLabel: taxpayerType === "general" ? "一般纳税人" : (taxpayerType === "individual" ? "个体工商户" : "小规模纳税人"),
      years: years,
      score: score,
      level: level,
      levelText: levelText,
      levelBadge: levelBadge,
      platformReportedSales: round1(platformReportedSales),
      platformGap: round1(platformGap),
      noInvoiceCostAmt: round1(noInvoiceCostAmt),
      breakdown: {
        vatLow: round1(vatLow * years),
        vatHigh: round1(vatHigh * years),
        citLow: round1(citLow * years),
        citHigh: round1(citHigh * years),
        pitLow: round1(pitLow * years),
        pitHigh: round1(pitHigh * years),
        principalLow: round1(principalLow),
        principalHigh: round1(principalHigh),
        lateFeeLow: round1(lateFeeLow),
        lateFeeHigh: round1(lateFeeHigh),
        fineMinRef: round1(fineMinRef),
        totalImpactLow: round1(totalImpactLow),
        totalImpactHigh: round1(totalImpactHigh),
        saveLow: round1(saveLow),
        saveHigh: round1(saveHigh)
      },
      checks: checks,
      summaryText: summaryText
    };
  }

  global.TAX_ENGINE = {
    CATEGORY_META: CATEGORY_META,
    calculateRisk: calculateRisk
  };
})(typeof window !== "undefined" ? window : globalThis);
