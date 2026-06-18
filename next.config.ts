import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Never bundle the local embedding stack into serverless functions — it's only
  // used by local scripts; prod uses the hosted HF query path. Keeps the function
  // bundle small and avoids shipping native onnxruntime binaries.
  serverExternalPackages: ['@xenova/transformers'],
};

export default nextConfig;
