// 可选的大模型日报摘要：仅服务端调用，密钥不进入前端。
// 任何失败（未配置 / 超时 / 非 2xx / 空响应）都返回 fallback 标记，由调用方降级为规则洞察。
export async function generateLlmSummary(dayContext, llmConfig = {}, fetchImpl = globalThis.fetch) {
  const enabled = Boolean(llmConfig.apiUrl && llmConfig.apiKey && llmConfig.model);
  if (!enabled) {
    return { enabled: false, used: false, fallback: false, text: null, error: null };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Number(llmConfig.timeoutMs) || 4000);
  try {
    const res = await fetchImpl(llmConfig.apiUrl, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${llmConfig.apiKey}`,
      },
      body: JSON.stringify({
        model: llmConfig.model,
        temperature: 0.4,
        max_tokens: 180,
        messages: [
          {
            role: 'system',
            content: '你是一名循证营养与运动健康助手。根据用户当日数据，用不超过 80 字的中文给出 1–2 条具体、可执行的建议，不做医疗诊断，不重复罗列数字。',
          },
          { role: 'user', content: JSON.stringify(dayContext) },
        ],
      }),
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`HTTP_${res.status}`);
    const data = await res.json();
    const text = data?.choices?.[0]?.message?.content?.trim();
    if (!text) throw new Error('EMPTY_RESPONSE');
    return { enabled: true, used: true, fallback: false, text, error: null };
  } catch (err) {
    const reason = err?.name === 'AbortError' ? 'TIMEOUT' : (err?.message || String(err));
    return { enabled: true, used: false, fallback: true, text: null, error: reason };
  } finally {
    clearTimeout(timer);
  }
}
