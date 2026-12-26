// 从“对方原话”里提取可以逐字核对的资料。宁可漏掉，也不推断。
const cityWords =
  '北京|上海|广州|深圳|杭州|成都|南京|苏州|武汉|西安|重庆|天津|长沙|厦门|青岛|宁波|郑州|合肥|福州|济南|昆明|大连|沈阳|珠海|无锡|佛山|东莞|香港|澳门|台北';
const jobWords =
  '产品经理|设计师|程序员|软件工程师|教师|老师|医生|护士|会计|工程师|编辑|记者|厨师|律师|摄影师|翻译|建筑师|兽医';
const hobbyWords =
  '摄影|散步|阅读|读书|跑步|游泳|爬山|徒步|画画|绘画|音乐|电影|做饭|烘焙|骑行|旅行|羽毛球|篮球|足球|网球|园艺|书法|攀岩|陶艺|看展';
export function extractFacts(messages) {
  const facts = [];
  for (const m of messages) {
    for (const part of m.text.split(/[。！？!?；;\n]/)) {
      const quote = part.trim();
      if (!quote) continue;
      // Deliberately conservative: omit questions, negation, reported/third-person/conditional claims.
      if (
        /[?？]/.test(m.text) ||
        /^(?:我|本人)/.test(quote) === false ||
        /[不没未无别勿莫非否他她你您]|不是|并非|听说|据说|如果|假如|可能|也许|曾经|以前|过去|不再|想过|例如|比如|假设|梦|[“”「」『』"]/.test(
          quote
        )
      )
        continue;
      const rules = [
        ['city', new RegExp('^(?:我|本人)(?:现在|目前)?(?:住在|居住在|现居|定居在)(' + cityWords + ')(?:市)?$')],
        ['job', new RegExp('^(?:我|本人)(?:现在|目前)?(?:是(?:一名|个)?|的职业是|从事)(' + jobWords + ')(?:工作)?$')],
        [
          'interests',
          new RegExp('^(?:我|本人)(?:喜欢|爱好是|的兴趣是)(' + hobbyWords + ')(?:[、和及与](' + hobbyWords + '))*$')
        ],
        [
          'preferences',
          /^(?:我|本人)(?:偏好|更喜欢)(清淡口味|清淡饮食|安静的环境|安静的地方|无糖饮料|热饮|冷饮|茶|咖啡)$/
        ],
        [
          'plans',
          new RegExp(
            '^(?:我|本人)(?:计划|打算|准备)(今天|明天|后天|这周|本周|下周|这个周末|这周末|下个月|本月)(?:去)?(' +
              hobbyWords +
              ')(?:一次)?$'
          )
        ]
      ];
      for (const [field, rule] of rules) {
        const hit = rule.exec(quote);
        if (hit) {
          facts.push({
            field,
            value:
              field === 'interests'
                ? quote.replace(/^(?:我|本人)(?:喜欢|爱好是|的兴趣是)/, '')
                : field === 'plans'
                  ? hit[1] + (quote.includes('去') ? '去' : '') + hit[2]
                  : hit[1],
            quote,
            message: m
          });
          break;
        }
      }
    }
  }
  return facts;
}

/** 单独一次活动不足以称为兴趣：兴趣类资料必须有明确的喜好表达。 */
export function supportedProfileSummary(fact) {
  if (!fact || typeof fact.value !== 'string' || typeof fact.quote !== 'string') return false;
  return fact.field !== 'interests' || /喜欢|喜爱|爱好|爱玩|爱看|爱吃|不爱|不喜欢|偏好|感兴趣/.test(fact.quote);
}
