import ControlHints from "@components/ControlHints";
import { InterfaceLanguage } from "../locales";
import { AppProps } from "next/app";
import { FC, useEffect } from "react";
import { ChakraProvider } from "@chakra-ui/react";
import theme from "@theme";
import { Layout } from "@components";

function RemoveLegacyPassages() {
    useEffect(() => {
        try {
            window.indexedDB?.deleteDatabase("lingva-incomplete-v1");
        } catch {
            // Restricted browser storage may be inaccessible. Retry on the next visit.
        }
    }, []);
    return null;
}

const App: FC<AppProps> = ({ Component, pageProps }) => (
    <ChakraProvider theme={theme}>
        <InterfaceLanguage>
            <RemoveLegacyPassages />
            <ControlHints />
            <Layout>
                <Component {...pageProps} />
            </Layout>
        </InterfaceLanguage>
    </ChakraProvider>
);

export default App;
