import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { spawn } from 'child_process';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

function createGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  app.post('/api/diagnose', async (req, res) => {
    try {
      const ai = createGeminiClient();
      if (!ai) {
        return res.status(503).json({
          error: '未检测到 GEMINI_API_KEY 环境变量，请在 AI Studio 的 Settings > Secrets 中配置密钥后重试。',
        });
      }

      const { question, contextSummary, focusTopic } = req.body as {
        question?: string;
        contextSummary?: string;
        focusTopic?: string;
      };

      if (!question || typeof question !== 'string' || !question.trim()) {
        return res.status(400).json({ error: '请输入需要诊断的库存或补货问题。' });
      }

      const systemInstruction = `你是 SmartStock Optimizer 的首席供应链与库存优化顾问，专精于零售电商动态安全库存 (SS)、再订货点 (ROP)、ABC-XYZ 分类矩阵、交期波动建模与呆滞库存去化。
请严格遵循以下要求：
1. 全程使用专业、精炼、易懂的简体中文作答，语气务实、数据驱动，面向电商卖家、零售采购员与仓库主管。
2. 紧扣用户提供的当前切片库存上下文数据（具体 SKU 编号、库龄天数、ABC-XYZ 标签、缺口天数、资金占用等），不要泛泛而谈。
3. 输出结构建议包含：【核心诊断结论】、【量化风险与资金测算】、【可执行补货/清仓动作清单（含优先级）】。
4. 控制篇幅在 450~700 字之间，使用清晰的 Markdown 小标题与项目列表，避免空洞套话。`;

      const prompt = `【当前业务切片数据摘要】
${contextSummary || '暂无附加摘要'}

${focusTopic ? `【关联知识切片主题】\n${focusTopic}\n` : ''}
【用户问诊问题】
${question.trim()}`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          systemInstruction,
          thinkingConfig: {
            thinkingLevel: ThinkingLevel.LOW,
          },
        },
      });

      const text = response.text;
      if (!text) {
        return res.status(502).json({ error: '模型返回为空，请稍后重试。' });
      }

      return res.json({ answer: text });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : '未知服务异常';
      const status = message.includes('429') || message.includes('RESOURCE_EXHAUSTED')
        ? 429
        : message.includes('403') || message.includes('PERMISSION_DENIED') || message.includes('API_KEY_INVALID')
        ? 403
        : 500;
      return res.status(status).json({
        error: `AI 诊断服务调用失败：${message}`,
      });
    }
  });

  app.post('/api/run-python', async (req, res) => {
    try {
      const { code } = req.body as { code?: string };
      if (!code || typeof code !== 'string' || !code.trim()) {
        return res.status(400).json({ error: 'Python 脚本内容不能为空。' });
      }
      if (code.length > 100_000) {
        return res.status(400).json({ error: '脚本长度超出限制。' });
      }

      const startTime = Date.now();
      const child = spawn('python3', ['-I', '-'], {
        env: {
          PATH: process.env.PATH || '/usr/local/bin:/usr/bin:/bin',
          SMARTSTOCK_OUTPUT_JSON: '1',
          PYTHONIOENCODING: 'utf-8',
        },
        stdio: ['pipe', 'pipe', 'pipe'],
      });

      let stdout = '';
      let stderr = '';
      let finished = false;
      const MAX_BYTES = 512 * 1024;

      const timer = setTimeout(() => {
        if (!finished) {
          finished = true;
          child.kill('SIGKILL');
          res.status(408).json({ error: 'Python 脚本执行超时（超过 6 秒）。' });
        }
      }, 6000);

      child.stdout.on('data', (chunk: Buffer) => {
        if (stdout.length < MAX_BYTES) {
          stdout += chunk.toString('utf-8');
        }
      });

      child.stderr.on('data', (chunk: Buffer) => {
        if (stderr.length < MAX_BYTES) {
          stderr += chunk.toString('utf-8');
        }
      });

      child.on('error', (err) => {
        if (!finished) {
          finished = true;
          clearTimeout(timer);
          res.status(500).json({ error: `无法启动 Python3 进程：${err.message}` });
        }
      });

      child.on('close', (exitCode) => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        const durationMs = Date.now() - startTime;

        let structured: {
          chartSvg?: string;
          tableHeaders?: string[];
          tableRows?: (string | number)[][];
          summary?: { label: string; value: string }[];
        } | null = null;

        let cleanStdout = stdout;
        const startMarker = '__SMARTSTOCK_JSON_START__';
        const endMarker = '__SMARTSTOCK_JSON_END__';
        const sIdx = stdout.indexOf(startMarker);
        const eIdx = stdout.indexOf(endMarker);
        if (sIdx !== -1 && eIdx !== -1 && eIdx > sIdx) {
          const jsonText = stdout.slice(sIdx + startMarker.length, eIdx).trim();
          cleanStdout = (stdout.slice(0, sIdx) + stdout.slice(eIdx + endMarker.length)).trim();
          try {
            structured = JSON.parse(jsonText);
          } catch {
            structured = null;
          }
        }

        return res.json({
          exitCode: exitCode ?? 0,
          durationMs,
          stdout: cleanStdout,
          stderr: stderr.trim(),
          structured,
        });
      });

      child.stdin.write(code);
      child.stdin.end();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '未知执行错误';
      return res.status(500).json({ error: `Python 执行失败：${msg}` });
    }
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SmartStock Optimizer server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
