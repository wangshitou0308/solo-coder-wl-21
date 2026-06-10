const mongoose = require('./db/mongoose');
const redis = require('./db/redis');
const config = require('./config');
const User = require('../models/User');
const Project = require('../models/Project');
const Term = require('../models/Term');
const TranslationMemory = require('../models/TranslationMemory');
const bcrypt = require('bcryptjs');

const languages = [
  { code: 'EN', name: 'English' },
  { code: 'ZH', name: '中文' },
  { code: 'JA', name: '日本語' },
  { code: 'KO', name: '한국어' },
  { code: 'FR', name: 'Français' },
  { code: 'DE', name: 'Deutsch' },
  { code: 'ES', name: 'Español' },
  { code: 'RU', name: 'Русский' }
];

async function seedUsers() {
  console.log('正在创建用户...');

  const hashedPassword = await bcrypt.hash('password123', 10);

  const users = [
    {
      username: 'admin',
      email: 'admin@example.com',
      password: hashedPassword,
      realName: '系统管理员',
      role: config.roles.ADMIN,
      phone: '13800000001',
      languages: [
        { code: 'ZH', name: '中文', proficiency: 'native' },
        { code: 'EN', name: 'English', proficiency: 'professional' }
      ],
      specialization: ['技术', '管理']
    },
    {
      username: 'pm1',
      email: 'pm1@example.com',
      password: hashedPassword,
      realName: '张经理',
      role: config.roles.PROJECT_MANAGER,
      phone: '13800000002',
      languages: [
        { code: 'ZH', name: '中文', proficiency: 'native' },
        { code: 'EN', name: 'English', proficiency: 'professional' }
      ],
      specialization: ['项目管理', 'IT']
    },
    {
      username: 'pm2',
      email: 'pm2@example.com',
      password: hashedPassword,
      realName: '李主任',
      role: config.roles.PROJECT_MANAGER,
      phone: '13800000003',
      languages: [
        { code: 'ZH', name: '中文', proficiency: 'native' },
        { code: 'JA', name: '日本語', proficiency: 'professional' }
      ],
      specialization: ['项目管理', '法律']
    },
    {
      username: 'trans1',
      email: 'trans1@example.com',
      password: hashedPassword,
      realName: '王译员',
      role: config.roles.TRANSLATOR,
      phone: '13800000011',
      languages: [
        { code: 'ZH', name: '中文', proficiency: 'native' },
        { code: 'EN', name: 'English', proficiency: 'professional' }
      ],
      specialization: ['IT', '技术文档']
    },
    {
      username: 'trans2',
      email: 'trans2@example.com',
      password: hashedPassword,
      realName: '刘翻译',
      role: config.roles.TRANSLATOR,
      phone: '13800000012',
      languages: [
        { code: 'ZH', name: '中文', proficiency: 'native' },
        { code: 'JA', name: '日本語', proficiency: 'professional' },
        { code: 'EN', name: 'English', proficiency: 'working' }
      ],
      specialization: ['游戏', '动漫']
    },
    {
      username: 'trans3',
      email: 'trans3@example.com',
      password: hashedPassword,
      realName: '陈翻译',
      role: config.roles.TRANSLATOR,
      phone: '13800000013',
      languages: [
        { code: 'ZH', name: '中文', proficiency: 'native' },
        { code: 'FR', name: 'Français', proficiency: 'professional' }
      ],
      specialization: ['文学', '商务']
    },
    {
      username: 'rev1',
      email: 'rev1@example.com',
      password: hashedPassword,
      realName: '赵审校',
      role: config.roles.REVIEWER,
      phone: '13800000021',
      languages: [
        { code: 'ZH', name: '中文', proficiency: 'native' },
        { code: 'EN', name: 'English', proficiency: 'native' }
      ],
      specialization: ['IT', '质量保证']
    },
    {
      username: 'rev2',
      email: 'rev2@example.com',
      password: hashedPassword,
      realName: '孙审校',
      role: config.roles.REVIEWER,
      phone: '13800000022',
      languages: [
        { code: 'ZH', name: '中文', proficiency: 'native' },
        { code: 'JA', name: '日本語', proficiency: 'professional' }
      ],
      specialization: ['游戏', '法律']
    },
    {
      username: 'client1',
      email: 'client1@example.com',
      password: hashedPassword,
      realName: '科技有限公司',
      role: config.roles.CLIENT,
      phone: '13800000031',
      languages: [{ code: 'ZH', name: '中文', proficiency: 'native' }],
      specialization: []
    },
    {
      username: 'client2',
      email: 'client2@example.com',
      password: hashedPassword,
      realName: '游戏工作室',
      role: config.roles.CLIENT,
      phone: '13800000032',
      languages: [
        { code: 'ZH', name: '中文', proficiency: 'native' },
        { code: 'JA', name: '日本語', proficiency: 'working' }
      ],
      specialization: []
    }
  ];

  await User.deleteMany({});
  const createdUsers = await User.create(users);
  const userMap = {};
  createdUsers.forEach(u => userMap[u.username] = u._id);

  console.log(`✓ 创建了 ${createdUsers.length} 个用户`);
  return userMap;
}

async function seedProjects(userMap) {
  console.log('\n正在创建项目...');

  const projects = [
    {
      name: '用户手册本地化项目',
      code: 'DOC-2024-001',
      description: '公司产品用户手册的多语言本地化项目',
      sourceLanguage: languages[1],
      targetLanguages: [languages[0], languages[2]],
      domain: 'IT',
      client: userMap.client1,
      projectManager: userMap.pm1,
      assignedTranslators: [userMap.trans1, userMap.trans2],
      assignedReviewers: [userMap.rev1, userMap.rev2],
      status: config.projectStatus.IN_PROGRESS,
      priority: 'high',
      deadline: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      startDate: new Date(),
      useGlossary: true,
      useTranslationMemory: true,
      tmMatchThreshold: 0.85,
      createdBy: userMap.admin,
      updatedBy: userMap.admin
    },
    {
      name: 'RPG游戏本地化',
      code: 'GAME-2024-001',
      description: '新款RPG游戏UI、剧情的多语言翻译',
      sourceLanguage: languages[2],
      targetLanguages: [languages[1], languages[0], languages[3]],
      domain: '游戏',
      client: userMap.client2,
      projectManager: userMap.pm2,
      assignedTranslators: [userMap.trans2, userMap.trans3],
      assignedReviewers: [userMap.rev2],
      status: config.projectStatus.IN_PROGRESS,
      priority: 'urgent',
      deadline: new Date(Date.now() + 15 * 24 * 60 * 60 * 1000),
      startDate: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000),
      useGlossary: true,
      useTranslationMemory: true,
      tmMatchThreshold: 0.9,
      createdBy: userMap.admin,
      updatedBy: userMap.admin
    },
    {
      name: '法律合同翻译',
      code: 'LEGAL-2024-001',
      description: '跨国合作法律合同翻译',
      sourceLanguage: languages[4],
      targetLanguages: [languages[1]],
      domain: '法律',
      client: userMap.client1,
      projectManager: userMap.pm2,
      assignedTranslators: [userMap.trans3],
      assignedReviewers: [userMap.rev1],
      status: config.projectStatus.DRAFT,
      priority: 'normal',
      deadline: new Date(Date.now() + 60 * 24 * 60 * 60 * 1000),
      useGlossary: true,
      useTranslationMemory: true,
      createdBy: userMap.admin,
      updatedBy: userMap.admin
    },
    {
      name: '官网多语改版',
      code: 'WEB-2024-001',
      description: '企业官网内容多语言版本',
      sourceLanguage: languages[1],
      targetLanguages: [languages[0], languages[2], languages[5], languages[6]],
      domain: '市场营销',
      client: userMap.client1,
      projectManager: userMap.pm1,
      assignedTranslators: [userMap.trans1, userMap.trans2],
      assignedReviewers: [userMap.rev1],
      status: config.projectStatus.COMPLETED,
      priority: 'normal',
      completionDate: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000),
      useGlossary: true,
      useTranslationMemory: true,
      createdBy: userMap.admin,
      updatedBy: userMap.admin
    }
  ];

  await Project.deleteMany({});
  const createdProjects = await Project.create(projects);
  const projectMap = {};
  createdProjects.forEach(p => projectMap[p.code] = p);

  console.log(`✓ 创建了 ${createdProjects.length} 个项目`);
  return projectMap;
}

async function seedTerms(userMap, projectMap) {
  console.log('\n正在创建术语...');

  const terms = [
    {
      scope: 'global',
      sourceTerm: 'API',
      sourceLanguage: languages[0],
      translations: [
        { language: languages[1], text: '应用程序接口', status: 'preferred' },
        { language: languages[1], text: 'API接口', status: 'allowed' },
        { language: languages[2], text: 'アプリケーションプログラミングインタフェース', status: 'preferred' },
        { language: languages[2], text: 'API', status: 'preferred' }
      ],
      partOfSpeech: 'noun',
      domain: ['IT', '技术'],
      caseSensitive: false,
      forbidden: false,
      definition: 'Application Programming Interface，应用程序之间的通信接口',
      example: '我们提供了REST API供开发者使用。',
      usageNote: '技术文档中通常直接使用API，首出现可加括号注释',
      synonyms: ['应用程序编程接口', '接口'],
      tags: ['技术', '编程'],
      createdBy: userMap.admin
    },
    {
      scope: 'global',
      sourceTerm: 'authentication',
      sourceLanguage: languages[0],
      translations: [
        { language: languages[1], text: '身份验证', status: 'preferred' },
        { language: languages[1], text: '认证', status: 'preferred' },
        { language: languages[1], text: '授权', status: 'forbidden' }
      ],
      partOfSpeech: 'noun',
      domain: ['IT', '安全'],
      caseSensitive: false,
      forbidden: false,
      definition: '验证用户或系统身份的过程',
      usageNote: '注意与authorization（授权）区分',
      synonyms: ['认证', '验证'],
      tags: ['安全', '用户'],
      createdBy: userMap.admin
    },
    {
      scope: 'project',
      project: projectMap['GAME-2024-001']?._id,
      sourceTerm: '勇者',
      sourceLanguage: languages[2],
      translations: [
        { language: languages[1], text: '勇者', status: 'preferred' },
        { language: languages[0], text: 'Hero', status: 'preferred' },
        { language: languages[0], text: 'Brave', status: 'deprecated' }
      ],
      partOfSpeech: 'noun',
      domain: ['游戏', 'RPG'],
      caseSensitive: false,
      forbidden: false,
      definition: 'RPG游戏中被选中拯救世界的人',
      synonyms: ['英雄', '主角'],
      tags: ['角色', 'RPG'],
      createdBy: userMap.pm2
    },
    {
      scope: 'global',
      sourceTerm: 'CPU',
      sourceLanguage: languages[0],
      translations: [
        { language: languages[1], text: '中央处理器', status: 'preferred' },
        { language: languages[1], text: 'CPU', status: 'preferred' },
        { language: languages[2], text: '中央演算処理装置', status: 'preferred' },
        { language: languages[2], text: 'CPU', status: 'preferred' }
      ],
      partOfSpeech: 'noun',
      domain: ['IT', '硬件'],
      caseSensitive: true,
      forbidden: false,
      definition: 'Central Processing Unit，计算机的核心处理器',
      tags: ['硬件', '计算机'],
      createdBy: userMap.pm1
    },
    {
      scope: 'global',
      sourceTerm: 'client',
      sourceLanguage: languages[0],
      translations: [
        { language: languages[1], text: '客户端', status: 'preferred' },
        { language: languages[1], text: '客户', status: 'allowed' },
        { language: languages[1], text: '顾客', status: 'forbidden' }
      ],
      partOfSpeech: 'noun',
      domain: ['IT', '商务'],
      caseSensitive: false,
      forbidden: false,
      definition: '在计算机领域指客户端程序；在商务领域指客户',
      usageNote: '根据上下文选择合适译法',
      tags: ['通用'],
      createdBy: userMap.admin
    }
  ];

  terms.forEach(t => { t.updatedBy = t.createdBy; });

  await Term.deleteMany({});
  const validTerms = terms.filter(t => t.scope === 'global' || (t.project && t.project.toString().length > 0));
  const createdTerms = await Term.create(validTerms);

  console.log(`✓ 创建了 ${createdTerms.length} 个术语`);
  return createdTerms;
}

async function seedTranslationMemory(userMap, projectMap) {
  console.log('\n正在创建翻译记忆库...');

  const tmEntries = [
    {
      scope: 'global',
      sourceLanguage: languages[0],
      targetLanguage: languages[1],
      sourceText: 'Welcome to our platform.',
      targetText: '欢迎使用我们的平台。',
      createdBy: userMap.rev1,
      reviewedBy: userMap.rev1,
      domain: '通用',
      quality: 100,
      isVerified: true,
      usageCount: 15
    },
    {
      scope: 'global',
      sourceLanguage: languages[0],
      targetLanguage: languages[1],
      sourceText: 'Please enter your username and password.',
      targetText: '请输入您的用户名和密码。',
      createdBy: userMap.rev1,
      reviewedBy: userMap.rev1,
      domain: 'IT',
      quality: 100,
      isVerified: true,
      usageCount: 42
    },
    {
      scope: 'global',
      sourceLanguage: languages[0],
      targetLanguage: languages[1],
      sourceText: 'Your account has been created successfully.',
      targetText: '您的账户已创建成功。',
      createdBy: userMap.rev1,
      reviewedBy: userMap.rev1,
      domain: 'IT',
      quality: 100,
      isVerified: true,
      usageCount: 28
    },
    {
      scope: 'global',
      sourceLanguage: languages[0],
      targetLanguage: languages[1],
      sourceText: 'Click the button to continue.',
      targetText: '点击按钮继续。',
      createdBy: userMap.rev1,
      reviewedBy: userMap.rev1,
      domain: 'IT',
      quality: 100,
      isVerified: true,
      usageCount: 36
    },
    {
      scope: 'global',
      sourceLanguage: languages[0],
      targetLanguage: languages[1],
      sourceText: 'For more information, please visit our website.',
      targetText: '如需更多信息，请访问我们的网站。',
      createdBy: userMap.rev1,
      reviewedBy: userMap.rev1,
      domain: '市场营销',
      quality: 100,
      isVerified: true,
      usageCount: 19
    },
    {
      scope: 'global',
      sourceLanguage: languages[1],
      targetLanguage: languages[0],
      sourceText: '请联系客服获取帮助。',
      targetText: 'Please contact customer support for assistance.',
      createdBy: userMap.rev1,
      reviewedBy: userMap.rev1,
      domain: '客户服务',
      quality: 100,
      isVerified: true,
      usageCount: 22
    },
    {
      scope: 'global',
      sourceLanguage: languages[2],
      targetLanguage: languages[1],
      sourceText: 'ゲームを開始します。',
      targetText: '开始游戏。',
      createdBy: userMap.rev2,
      reviewedBy: userMap.rev2,
      domain: '游戏',
      quality: 100,
      isVerified: true,
      usageCount: 31
    },
    {
      scope: 'global',
      sourceLanguage: languages[2],
      targetLanguage: languages[1],
      sourceText: '新しいゲームを始める',
      targetText: '开始新游戏',
      createdBy: userMap.rev2,
      reviewedBy: userMap.rev2,
      domain: '游戏',
      quality: 100,
      isVerified: true,
      usageCount: 27
    },
    {
      scope: 'project',
      project: projectMap['DOC-2024-001']?._id,
      sourceLanguage: languages[1],
      targetLanguage: languages[0],
      sourceText: '本产品支持多种操作系统。',
      targetText: 'This product supports multiple operating systems.',
      createdBy: userMap.rev1,
      reviewedBy: userMap.rev1,
      domain: 'IT',
      quality: 100,
      isVerified: true,
      usageCount: 8
    },
    {
      scope: 'project',
      project: projectMap['WEB-2024-001']?._id,
      sourceLanguage: languages[1],
      targetLanguage: languages[0],
      sourceText: '我们致力于为客户提供最优质的服务。',
      targetText: 'We are committed to providing the highest quality service to our customers.',
      createdBy: userMap.rev1,
      reviewedBy: userMap.rev1,
      domain: '市场营销',
      quality: 100,
      isVerified: true,
      usageCount: 12
    }
  ];

  const { TranslatorMonthlyStat, ProjectDailyProgress } = require('../models/Statistics');
  await TranslatorMonthlyStat.deleteMany({});
  await ProjectDailyProgress.deleteMany({});

  await TranslationMemory.deleteMany({});
  const validTms = tmEntries.filter(t => t.scope === 'global' || (t.project && t.project.toString().length > 0));
  const createdTMs = await TranslationMemory.create(validTms);

  console.log(`✓ 创建了 ${createdTMs.length} 条翻译记忆`);
  return createdTMs;
}

async function main() {
  console.log('\n' + '='.repeat(60));
  console.log('  初始化种子数据');
  console.log('='.repeat(60) + '\n');

  try {
    await mongoose.connect();
    console.log('✓ MongoDB 已连接\n');

    const userMap = await seedUsers();
    const projectMap = await seedProjects(userMap);
    await seedTerms(userMap, projectMap);
    await seedTranslationMemory(userMap, projectMap);

    console.log('\n' + '='.repeat(60));
    console.log('✓ 种子数据初始化完成！');
    console.log('='.repeat(60));
    console.log('\n测试账户（密码均为: password123）:');
    console.log('  管理员:     admin / password123');
    console.log('  项目经理:   pm1, pm2 / password123');
    console.log('  译员:       trans1, trans2, trans3 / password123');
    console.log('  审校:       rev1, rev2 / password123');
    console.log('  客户:       client1, client2 / password123');
    console.log('\n');

    process.exit(0);
  } catch (error) {
    console.error('\n✗ 初始化失败:', error.message);
    console.error(error.stack);
    process.exit(1);
  }
}

main();
