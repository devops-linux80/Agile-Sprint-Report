
import { GoogleGenAI, Type } from "@google/genai";
import { SprintData, AnalysisResponse } from "../types";

// Initialize the Google GenAI client using the environment variable.
const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });

/**
 * Persistent session caching to prevent redundant API calls
 */
const getCache = <T>(key: string): T | null => {
  const cached = sessionStorage.getItem(`gemini_cache_${key}`);
  return cached ? JSON.parse(cached) : null;
};

const setCache = <T>(key: string, value: T): void => {
  sessionStorage.setItem(`gemini_cache_${key}`, JSON.stringify(value));
};

const sleep = (ms: number) => new Promise(res => setTimeout(res, ms));

/**
 * Utility to retry API calls with jittered exponential backoff on 429 errors
 */
async function callWithRetry<T>(fn: () => Promise<T>, retries = 3, delay = 2000): Promise<T> {
  try {
    return await fn();
  } catch (error: any) {
    const errorStr = JSON.stringify(error);
    const isRateLimit = errorStr.includes('429') || errorStr.includes('RESOURCE_EXHAUSTED') || error?.message?.includes('429');
    
    if (retries > 0 && isRateLimit) {
      const jitter = Math.random() * 1000;
      const waitTime = delay + jitter;
      console.warn(`Gemini API Quota/Rate Limit (429). Retrying in ${Math.round(waitTime)}ms... (${retries} left)`);
      await sleep(waitTime);
      return callWithRetry(fn, retries - 1, delay * 2);
    }
    throw error;
  }
}

function getCacheHash(data: SprintData[]): string {
  return data.map(s => `${s.sprintId}-${s.completedSP}`).join('|');
}

/**
 * Generates executive insights using Gemini 3 Flash for speed and higher quota availability.
 */
export async function generateExecutiveInsights(sprintHistory: SprintData[]): Promise<AnalysisResponse> {
  const hash = getCacheHash(sprintHistory);
  const cacheKey = `insights_${hash}`;
  const cached = getCache<AnalysisResponse>(cacheKey);
  if (cached) return cached;

  const prompt = `
    Analyze this Agile sprint data for a CEO: ${JSON.stringify(sprintHistory)}
    Provide exactly 5 DATA INSIGHTS and 5 PREDICTIVE INSIGHTS.
    Focus on velocity stability, scope creep, and delivery predictability.
  `;

  const schema = {
    type: Type.OBJECT,
    properties: {
      dataInsights: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            observation: { type: Type.STRING },
            recommendation: { type: Type.STRING },
            priority: { type: Type.STRING, enum: ["High", "Medium", "Low"] }
          },
          required: ["title", "observation", "recommendation", "priority"]
        }
      },
      predictiveInsights: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            observation: { type: Type.STRING },
            recommendation: { type: Type.STRING },
            priority: { type: Type.STRING, enum: ["High", "Medium", "Low"] }
          },
          required: ["title", "observation", "recommendation", "priority"]
        }
      }
    },
    required: ["dataInsights", "predictiveInsights"]
  };

  try {
    const result = await callWithRetry(async () => {
      // Using gemini-3-flash-preview for better quota stability.
      const response = await ai.models.generateContent({
        model: "gemini-3-flash-preview",
        contents: prompt,
        config: { 
          responseMimeType: "application/json", 
          responseSchema: schema 
        }
      });
      const text = response.text;
      if (!text) throw new Error("Empty response from AI");
      return JSON.parse(text);
    });
    setCache(cacheKey, result);
    return result;
  } catch (error) {
    console.error("Gemini Analysis Error:", error);
    throw error; // Rethrow to let the UI handle it
  }
}

export interface ExecutiveNarrative {
  situation: string;
  complication: string;
  resolution: string;
}

/**
 * Generates an executive performance narrative based on sprint data.
 */
export async function generateExecutiveNarrative(sprintHistory: SprintData[]): Promise<ExecutiveNarrative> {
  const hash = getCacheHash(sprintHistory);
  const cacheKey = `narrative_${hash}`;
  const cached = getCache<ExecutiveNarrative>(cacheKey);
  if (cached) return cached;

  const prompt = `Craft a situation-complication-resolution narrative for a CEO based on this sprint history: ${JSON.stringify(sprintHistory)}`;

  const schema = {
    type: Type.OBJECT,
    properties: {
      situation: { type: Type.STRING },
      complication: { type: Type.STRING },
      resolution: { type: Type.STRING }
    },
    required: ["situation", "complication", "resolution"]
  };

  try {
    const result = await callWithRetry(async () => {
      const response = await ai.models.generateContent({
        model: "gemini-3-flash-preview",
        contents: prompt,
        config: { 
          responseMimeType: "application/json", 
          responseSchema: schema 
        }
      });
      const text = response.text;
      if (!text) throw new Error("Empty response from AI");
      return JSON.parse(text);
    });
    setCache(cacheKey, result);
    return result;
  } catch (error) {
    console.error("Gemini Narrative Error:", error);
    throw error;
  }
}
