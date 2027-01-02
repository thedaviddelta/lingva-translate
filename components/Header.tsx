import { languages, useUI } from "../locales";
import LanguageManager from "./LanguageManager";
import { FC } from "react";
import Head from "next/head";
import NextLink from "next/link";
import { Flex, Select, Tooltip, HStack, IconButton, Link, useColorModeValue } from "@chakra-ui/react";
import { FaGithub } from "react-icons/fa";
import Image from "next/image";
import { ColorModeToggler } from ".";

type Props = {
    [key: string]: any
};

const Header: FC<Props> = (props) => {
    const { t, locale, change } = useUI();
    return (
    <>
        <Head>
            <link rel="prefetch" href="/banner_light.svg" />
            <link rel="prefetch" href="/banner_dark.svg" />
        </Head>

        <Flex
            as="header"
            px={1}
            py={3}
            justify="space-around"
            align="center"
            w="full"
            {...props}
        >
            <NextLink href="/" passHref={true}>
                <Link display="flex" title={t("Accueil")} maxW={["19vw", "110px"]}>
                    <Image
                        src={useColorModeValue("/banner_light.svg", "/banner_dark.svg")}
                        alt="Logo"
                        width={110}
                        height={64}
                    />
                </Link>
            </NextLink>
            <HStack spacing={[1, 3]}>
                {process.env.NEXT_PUBLIC_LINGVA_MANAGER === "1" && <LanguageManager />}
                <ColorModeToggler
                    variant={useColorModeValue("outline", "solid")}
                />
                <Tooltip hasArrow label={t("Ouvrir le dépôt GitHub")}>
                <IconButton
                    as={Link}
                    href="https://github.com/thedaviddelta/lingva-translate"
                    isExternal={true}
                    aria-label="GitHub"
                    icon={<FaGithub />}
                    colorScheme="lingva"
                    variant={useColorModeValue("outline", "solid")}
                />
                </Tooltip>
                <Tooltip hasArrow label={t("Langue de l’interface")}>
                    <Select aria-label={t("Langue de l’interface")} value={locale}
                        onChange={event => change(event.target.value)} width={["7.25rem", "8.5rem"]}
                        fontSize="sm" fontWeight="semibold" sx={{ pl: 2, pr: 7 }} borderColor="currentColor">
                        {Object.entries(languages).map(([code, name]) =>
                            <option key={code} value={code} lang={code}>{name}</option>)}
                    </Select>
                </Tooltip>
            </HStack>
        </Flex>
    </>
    );
};

export default Header;
