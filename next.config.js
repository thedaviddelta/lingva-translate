const withPWA = require("next-pwa");

module.exports = withPWA({
    // Next 12 SWC can zero the ZIP central directory size in minified DOCX exports.
    env: {
        LT_CHAR_LIMIT: process.env.LT_CHAR_LIMIT || "-1",
        LINGVA_AUDIO_MINUTES: process.env.LINGVA_AUDIO_MINUTES || "5",
        LINGVA_AUDIO_MIB: process.env.LINGVA_AUDIO_MIB || process.env.LINGVA_DOCUMENT_MIB || "20",
        LINGVA_DOCUMENT_MIB: process.env.LINGVA_DOCUMENT_MIB || "20"
    },
    swcMinify: false,
    ...(process.env.LINGVA_BUILD_CPUS ? { experimental: { cpus: Number(process.env.LINGVA_BUILD_CPUS) } } : {}),
    pwa: {
        dest: "public"
    },
    async headers() {
        return [
            {
                source: "/(.*)",
                headers: [
                    {
                        key: "Permissions-Policy",
                        value: "interest-cohort=()"
                    }
                ]
            }
        ]
    }
});
