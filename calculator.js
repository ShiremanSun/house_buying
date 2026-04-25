/*
 * 北京买房预期计算器
 * 纯静态 JS，零依赖。
 *
 * 模块划分：
 *   1) BJ_2024       —— 北京 2024 政策常量（公积金 / 利率 / 最低首付 / 额度）
 *   2) 纯计算函数    —— monthlyPayment / 公积金 / 社保 / 税后 / 贷款拆分 / calculate
 *   3) UI 控制器     —— 读取表单、校验、渲染结果、Canvas 曲线
 *
 * 所有"金额单位"均为：人民币「元」；仅在渲染时转成「万元」展示。
 */

(function () {
  'use strict';

  /* -------------------------------------------------------------------------
   * 1) 北京 2024 政策常量
   * ----------------------------------------------------------------------- */

  const BJ_2024 = Object.freeze({
    // 公积金（2024/7 起）：缴存基数上限 31884；单位 + 个人各 12%
    fundBase: 31884,
    fundRateEmployee: 0.12,
    fundRateEmployer: 0.12,
    fundMonthlyCapTotal: 31884 * 0.24, // 7652.16

    // 五险个人缴纳合计比例（养老 8% + 医疗 2% + 失业 0.5%）
    socialInsurancePersonalRate: 0.105,
    siBase: 35283,

    // 最低首付
    downPaymentMinFirst: 0.35,
    downPaymentMinSecond: 0.40,

    // 利率（等额本息，2024 参考值）
    commercialRateFirst: 0.0395,
    commercialRateSecond: 0.0445,
    fundRateFirst: 0.0285,
    fundRateSecond: 0.03325,

    // 公积金最高贷款额度
    fundLoanCapFirst: 1_200_000,
    fundLoanCapSecond: 800_000,

    // 简化个税：月度起征点
    taxThreshold: 5000,
  });

  /* -------------------------------------------------------------------------
   * 2) 纯计算函数（无副作用）
   * ----------------------------------------------------------------------- */

  function monthlyPayment(principal, annualRate, years) {
    const n = years * 12;
    if (principal <= 0 || n <= 0) return 0;
    const r = annualRate / 12;
    if (r === 0) return principal / n;
    const pow = Math.pow(1 + r, n);
    return (principal * r * pow) / (pow - 1);
  }

  function monthlyFundContribution(pretax, _useBeijingMax) {
    const base = Math.min(pretax, BJ_2024.fundBase);
    return base * (BJ_2024.fundRateEmployee + BJ_2024.fundRateEmployer);
  }

  function monthlySocialInsurancePersonal(pretax) {
    const base = Math.min(pretax, BJ_2024.siBase);
    return base * BJ_2024.socialInsurancePersonalRate;
  }

  function approximatePersonalIncomeTax(taxable) {
    if (taxable <= 0) return 0;
    const brackets = [
      [3000, 0.03, 0],
      [12000, 0.10, 210],
      [25000, 0.20, 1410],
      [35000, 0.25, 2660],
      [55000, 0.30, 4410],
      [80000, 0.35, 7160],
      [Infinity, 0.45, 15160],
    ];
    for (let i = 0; i < brackets.length; i++) {
      const [cap, rate, quick] = brackets[i];
      if (taxable <= cap) return Math.max(0, taxable * rate - quick);
    }
    return 0;
  }

  function afterTaxSalary(pretax, fundPersonal, siPersonal) {
    const taxable = Math.max(0, pretax - fundPersonal - siPersonal - BJ_2024.taxThreshold);
    const tax = approximatePersonalIncomeTax(taxable);
    return pretax - fundPersonal - siPersonal - tax;
  }

  function splitLoan(totalLoan, isFirstHome) {
    const fundCap = isFirstHome ? BJ_2024.fundLoanCapFirst : BJ_2024.fundLoanCapSecond;
    const fundLoan = Math.max(0, Math.min(totalLoan, fundCap));
    const commercialLoan = Math.max(0, totalLoan - fundLoan);
    return { fundLoan, commercialLoan };
  }

  function calculate(inputs) {
    const {
      cashSavings,
      monthlySalaryPretax,
      targetHousePrice,
      downPaymentRatio,
      loanYears,
      isFirstHome,
      monthlyExpense,
      useBeijingMaxFund,
    } = inputs;

    const minRatio = isFirstHome ? BJ_2024.downPaymentMinFirst : BJ_2024.downPaymentMinSecond;
    if (downPaymentRatio + 1e-9 < minRatio) {
      return {
        error:
          '北京' +
          (isFirstHome ? '首套' : '二套') +
          '最低首付比例为 ' +
          (minRatio * 100).toFixed(0) +
          '%，当前 ' +
          (downPaymentRatio * 100).toFixed(1) +
          '% 不满足要求',
      };
    }

    const downPayment = targetHousePrice * downPaymentRatio;
    const loanTotal = targetHousePrice - downPayment;

    const fundMonthlyTotal = monthlyFundContribution(monthlySalaryPretax, useBeijingMaxFund);
    const fundPersonal = fundMonthlyTotal / 2;
    const siPersonal = monthlySocialInsurancePersonal(monthlySalaryPretax);
    const netSalary = afterTaxSalary(monthlySalaryPretax, fundPersonal, siPersonal);
    const monthlyNetSavings = netSalary - monthlyExpense;
    // 每月可用于买房的储蓄：到手净结余 + 全部公积金（公积金可用于首付或还贷）
    const monthlySavingSpeed = monthlyNetSavings + fundMonthlyTotal;

    if (monthlySavingSpeed <= 0) {
      return { error: '月结余为负或为零，无法积累首付。请降低月均支出或调整薪资输入。' };
    }

    const gap = downPayment - cashSavings;
    const monthsToDownPayment = gap <= 0 ? 0 : Math.ceil(gap / monthlySavingSpeed);

    const { fundLoan, commercialLoan } = splitLoan(loanTotal, isFirstHome);
    const fundRate = isFirstHome ? BJ_2024.fundRateFirst : BJ_2024.fundRateSecond;
    const commRate = isFirstHome ? BJ_2024.commercialRateFirst : BJ_2024.commercialRateSecond;
    const fundMonthlyInstallment = monthlyPayment(fundLoan, fundRate, loanYears);
    const commMonthlyInstallment = monthlyPayment(commercialLoan, commRate, loanYears);
    const monthlyInstallment = fundMonthlyInstallment + commMonthlyInstallment;
    const totalInterest = monthlyInstallment * loanYears * 12 - loanTotal;
    const totalHousePrice = downPayment + loanTotal + totalInterest;

    const savingsCurve = [];
    const targetPoints = Math.min(monthsToDownPayment, 1200);
    let acc = cashSavings;
    for (let m = 0; m <= targetPoints; m++) {
      savingsCurve.push({ month: m, amount: acc });
      acc += monthlySavingSpeed;
    }

    return {
      error: null,
      downPayment,
      loanTotal,
      fundLoan,
      commercialLoan,
      fundRate,
      commRate,
      fundMonthlyInstallment,
      commMonthlyInstallment,
      monthlyInstallment,
      totalInterest,
      totalHousePrice,
      monthsToDownPayment,
      totalTimelineMonths: monthsToDownPayment + loanYears * 12,
      monthlyNetSavings,
      monthlySavingSpeed,
      fundMonthlyTotal,
      fundPersonal,
      siPersonal,
      netSalary,
      loanYears,
      isFirstHome,
      inputs,
      savingsCurve,
    };
  }

  // 暴露纯函数给 tests.html 使用
  window.__bjCalc = {
    BJ_2024,
    monthlyPayment,
    monthlyFundContribution,
    monthlySocialInsurancePersonal,
    approximatePersonalIncomeTax,
    afterTaxSalary,
    splitLoan,
    calculate,
  };

  /* -------------------------------------------------------------------------
   * 3) UI 控制器
   * ----------------------------------------------------------------------- */

  function $(id) {
    return document.getElementById(id);
  }

  function readInputs() {
    const num = (id) => {
      const el = $(id);
      if (!el) return NaN;
      const v = el.value;
      if (v === '' || v === null || v === undefined) return NaN;
      return Number(v);
    };
    return {
      cashSavings: num('cashSavings'),
      monthlySalaryPretax: num('monthlySalaryPretax'),
      targetHousePrice: num('targetHousePrice'),
      downPaymentRatio: num('downPaymentRatio') / 100,
      loanYears: num('loanYears'),
      isFirstHome: $('isFirstHome').value === 'first',
      monthlyExpense: num('monthlyExpense'),
      useBeijingMaxFund: $('useBeijingMaxFund').checked,
    };
  }

  function validate(inputs) {
    const errors = {};
    const isFiniteNum = (v) => typeof v === 'number' && isFinite(v);
    if (!isFiniteNum(inputs.cashSavings) || inputs.cashSavings < 0) errors.cashSavings = '请输入非负数字';
    if (!isFiniteNum(inputs.monthlySalaryPretax) || inputs.monthlySalaryPretax <= 0)
      errors.monthlySalaryPretax = '请输入大于 0 的数字';
    if (!isFiniteNum(inputs.targetHousePrice) || inputs.targetHousePrice <= 0)
      errors.targetHousePrice = '请输入大于 0 的数字';
    if (!isFiniteNum(inputs.downPaymentRatio) || inputs.downPaymentRatio <= 0 || inputs.downPaymentRatio > 1)
      errors.downPaymentRatio = '首付比例应在 1% ~ 100%';
    if (!isFiniteNum(inputs.loanYears) || inputs.loanYears <= 0) errors.loanYears = '请选择贷款年限';
    if (!isFiniteNum(inputs.monthlyExpense) || inputs.monthlyExpense < 0) errors.monthlyExpense = '请输入非负数字';
    return errors;
  }

  function renderErrors(errors) {
    document.querySelectorAll('.err[data-err-for]').forEach((el) => {
      const key = el.getAttribute('data-err-for');
      el.textContent = errors[key] || '';
    });
  }

  function clearGlobalError() {
    const el = $('globalError');
    if (!el) return;
    el.hidden = true;
    el.textContent = '';
  }

  function renderGlobalError(msg) {
    const el = $('globalError');
    if (!el) return;
    el.hidden = false;
    el.textContent = msg;
    const summary = $('summary');
    if (summary) summary.innerHTML = '';
  }

  function yuanToWan(v) {
    return (v / 10000).toFixed(1) + ' 万元';
  }
  function yuanToYuan0(v) {
    return Math.round(v).toLocaleString('zh-CN') + ' 元';
  }
  function monthsToHuman(m) {
    if (m <= 0) return '立即可购房';
    const y = Math.floor(m / 12);
    const mm = m % 12;
    if (y === 0) return mm + ' 个月';
    if (mm === 0) return y + ' 年';
    return y + ' 年 ' + mm + ' 个月';
  }
  function pctStr(p) {
    const s = (p * 100).toFixed(3);
    return s.replace(/\.?0+$/, '') + '%';
  }
  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }
  function kv(k, v) {
    return (
      '<div class="kv"><div class="kv-k">' +
      escapeHtml(k) +
      '</div><div class="kv-v">' +
      escapeHtml(v) +
      '</div></div>'
    );
  }

  function renderSummary(r) {
    clearGlobalError();
    const summary = $('summary');
    if (!summary) return;
    const firstOrSecond = r.isFirstHome ? '首套' : '二套';
    const html = [
      '<div class="summary-grid">',
      kv('首付金额', yuanToWan(r.downPayment)),
      kv('贷款总额', yuanToWan(r.loanTotal)),
      kv(
        '贷款拆分',
        '公积金 ' +
          yuanToWan(r.fundLoan) +
          ' @ ' +
          pctStr(r.fundRate) +
          '；商贷 ' +
          yuanToWan(r.commercialLoan) +
          ' @ ' +
          pctStr(r.commRate) +
          '（' +
          firstOrSecond +
          '）'
      ),
      kv(
        '月供（等额本息）',
        yuanToYuan0(r.monthlyInstallment) +
          '（公积金 ' +
          yuanToYuan0(r.fundMonthlyInstallment) +
          ' + 商贷 ' +
          yuanToYuan0(r.commMonthlyInstallment) +
          '）'
      ),
      kv('总利息', yuanToWan(r.totalInterest)),
      kv('总房款（首付 + 本金 + 利息）', yuanToWan(r.totalHousePrice)),
      kv(
        '每月可储蓄',
        yuanToYuan0(r.monthlySavingSpeed) +
          '（到手净结余 ' +
          yuanToYuan0(r.monthlyNetSavings) +
          ' + 公积金 ' +
          yuanToYuan0(r.fundMonthlyTotal) +
          '）'
      ),
      kv('预计凑齐首付时间', monthsToHuman(r.monthsToDownPayment)),
      kv('完整时间线（攒首付 + 还贷）', monthsToHuman(r.totalTimelineMonths)),
      '</div>',
    ].join('');
    summary.innerHTML = html;
  }

  function drawSavingsCurve(canvas, curve, targetDownPayment) {
    if (!canvas || !canvas.getContext) return;
    canvas.__lastCurve = curve;
    canvas.__lastTarget = targetDownPayment;

    const dpr = window.devicePixelRatio || 1;
    const cssW = canvas.clientWidth || canvas.width;
    const cssH = canvas.clientHeight || canvas.height;
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    const ctx = canvas.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, cssW, cssH);

    const pad = { l: 56, r: 16, t: 18, b: 34 };
    const w = cssW - pad.l - pad.r;
    const h = cssH - pad.t - pad.b;
    if (w <= 0 || h <= 0) return;

    const maxMonth = Math.max(curve.length - 1, 1);
    const lastAmt = curve.length ? curve[curve.length - 1].amount : 0;
    const maxY = Math.max(targetDownPayment, lastAmt) * 1.08 || 1;

    // 轴
    ctx.strokeStyle = '#bbb';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(pad.l, pad.t);
    ctx.lineTo(pad.l, pad.t + h);
    ctx.lineTo(pad.l + w, pad.t + h);
    ctx.stroke();

    // Y 轴
    ctx.fillStyle = '#666';
    ctx.font = '11px -apple-system, "PingFang SC", sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    const yAxisLabels = [
      { v: 0, label: '0' },
      { v: targetDownPayment, label: '首付 ' + (targetDownPayment / 10000).toFixed(0) + ' 万' },
      { v: maxY, label: (maxY / 10000).toFixed(0) + ' 万' },
    ];
    yAxisLabels.forEach((t) => {
      const y = pad.t + h - (t.v / maxY) * h;
      ctx.fillText(t.label, pad.l - 6, y);
      ctx.strokeStyle = '#eee';
      ctx.beginPath();
      ctx.moveTo(pad.l, y);
      ctx.lineTo(pad.l + w, y);
      ctx.stroke();
    });

    // X 轴
    ctx.fillStyle = '#666';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const xTicks = [0, Math.floor(maxMonth / 2), maxMonth];
    xTicks.forEach((m) => {
      const x = pad.l + (m / maxMonth) * w;
      ctx.fillText(m + ' 月', x, pad.t + h + 6);
    });

    // 首付目标虚线
    const targetY = pad.t + h - (targetDownPayment / maxY) * h;
    ctx.setLineDash([6, 4]);
    ctx.strokeStyle = '#e74c3c';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(pad.l, targetY);
    ctx.lineTo(pad.l + w, targetY);
    ctx.stroke();
    ctx.setLineDash([]);

    // 储蓄折线
    ctx.strokeStyle = '#2c8cff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < curve.length; i++) {
      const p = curve[i];
      const x = pad.l + (p.month / maxMonth) * w;
      const y = pad.t + h - (Math.min(p.amount, maxY) / maxY) * h;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // 终点圆点
    const last = curve[curve.length - 1];
    if (last) {
      const x = pad.l + (last.month / maxMonth) * w;
      const y = pad.t + h - (Math.min(last.amount, maxY) / maxY) * h;
      ctx.fillStyle = '#2c8cff';
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function onCalcClick() {
    const inputs = readInputs();
    const errors = validate(inputs);
    renderErrors(errors);
    if (Object.keys(errors).length) {
      clearGlobalError();
      return;
    }
    const r = calculate(inputs);
    if (r.error) {
      renderGlobalError(r.error);
      return;
    }
    renderSummary(r);
    drawSavingsCurve($('savingsChart'), r.savingsCurve, r.downPayment);
  }

  function init() {
    const btn = $('calcBtn');
    if (btn) btn.addEventListener('click', onCalcClick);

    document.querySelectorAll('.err[data-err-for]').forEach((el) => {
      const id = el.getAttribute('data-err-for');
      const input = $(id);
      if (input) input.addEventListener('input', () => (el.textContent = ''));
    });

    window.addEventListener('resize', () => {
      const canvas = $('savingsChart');
      if (canvas && canvas.__lastCurve) {
        drawSavingsCurve(canvas, canvas.__lastCurve, canvas.__lastTarget);
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
