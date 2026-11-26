// Downloads the local fallback model into MODEL_CACHE_DIR so the server can start without internet.
// Used by the Docker build; can also be run by hand: npm run download-model
import path from "node:path";
import { pipeline, env } from "@huggingface/transformers";

const model = process.env.LOCAL_MODEL || "Xenova/twitter-roberta-base-sentiment-latest";
env.cacheDir = path.resolve(process.env.MODEL_CACHE_DIR || ".cache/models");

const classify = await pipeline("text-classification", model, { dtype: "q8" });
const [out] = await classify("The delivery was late and nobody replied.");
console.log(`Model ${model} ready in ${env.cacheDir}. Test prediction: ${out.label} (${Math.round(out.score * 100)}%)`);
