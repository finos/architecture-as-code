import { Option } from '../../../model/adr/option.js';
import { Link } from '../../../model/adr/link.js';
import { AdrMarkdown } from '../../components/adr-renderer/AdrMarkdown.js';
import { Decision } from '../../../model/adr/decision.js';
import { AdrStatus } from '../../../model/adr/adr-status/adrStatus.js';
import { documentHref } from '../../../navigation/document-href.js';

export function StyleTitle(props: { title: string }) {
    return (
        <p className="pb-1 font-bold border-b text-lg text-blue-400/100 collapse-title peer-checked:text-accent m-auto p-auto ps-0 min-h-auto">
            {props.title}
        </p>
    );
}

export function GetDate(props: { date: string }) {
    const newDate = new Date(props.date);

    return (
        <div className="font-bold inline">
            {newDate.getDate()} {newDate.toLocaleString('default', { month: 'short' })},{' '}
            {newDate.getFullYear()} <p className="inline font-normal">at</p> {newDate.getHours()}:
            {newDate.getMinutes()}
        </div>
    );
}

export function DisplayLinks(props: { links?: Link[] | null }) {
    const returnList = [];
    for (const link of props.links ?? []) {
        returnList.push(
            <li key={link.rel} className="ms-3 list-row">
                <a href={documentHref(link.href)} rel="noopener noreferrer" target="_blank" className="underline">
                    {link.rel}
                </a>
            </li>
        );
    }
    return returnList;
}

export function DisplayDecisionDrivers(props: { drivers?: string[] | null }) {
    const returnList = [];
    for (const driver of props.drivers ?? []) {
        returnList.push(
            <li className="ms-3" key={driver}>
                {driver}
            </li>
        );
    }
    return returnList;
}

function getListOfConsequences(consequences: string[] | null | undefined, positive: boolean) {
    const items = consequences ?? [];
    const returnList = [];
    let bulletStyling = 'ps-4 marker-negative list-none';
    if (positive) {
        bulletStyling = 'ps-4 marker-positive list-none';
    }
    for (let i = 0; i < items.length; i++) {
        returnList.push(
            <li key={items[i].valueOf()} className={bulletStyling}>
                {items[i].valueOf()}
            </li>
        );
    }
    return returnList;
}

export function DisplayConsideredOptions(props: { consideredOptions?: Option[] | null }) {
    const returnList = [];
    for (const [index, consideredOption] of (props.consideredOptions ?? []).entries()) {
        returnList.push(
            <div className="mt-3">
                <div className="collapse collapse-arrow border border-l-4 border-base-300 border-l-blue-500">
                    <input type="checkbox" />
                    <div className="collapse-title font-bold">{consideredOption.name}</div>

                    <div className="collapse-content border-t border-base-300">
                        <div className=" pt-1 pe-2 markdownParagraphSpacing">
                            <AdrMarkdown label={`Considered option ${index + 1}: ${consideredOption.name}`}>
                                {consideredOption.description}
                            </AdrMarkdown>
                        </div>
                        <br></br>
                        <p className="font-bold"> Positive Consequences:</p>
                        {getListOfConsequences(consideredOption.positiveConsequences, true)}
                        <br></br>
                        <p className="font-bold"> Negative Consequences:</p>
                        {getListOfConsequences(consideredOption.negativeConsequences, false)}
                    </div>
                </div>
            </div>
        );
    }
    return returnList;
}

export function DisplayChosenOption(props: { decisionOutcome: Decision }) {
    const chosenOption = props.decisionOutcome?.chosenOption;
    if (!chosenOption) {
        return null;
    }

    return (
        <div className="pt-2">
            <p className="font-bold pb-1">{chosenOption.name}</p>

            <div className=" pt-1 pb-1 pe-2 markdownParagraphSpacing">
                <AdrMarkdown label={`Chosen option: ${chosenOption.name}`}>{chosenOption.description}</AdrMarkdown>
            </div>

            <p className="font-bold"> Positive Consequences:</p>
            {getListOfConsequences(chosenOption.positiveConsequences, true)}

            <p className="font-bold mt-4"> Negative Consequences:</p>
            {getListOfConsequences(chosenOption.negativeConsequences, false)}

            <p className="font-bold mt-4"> Decision Rational:</p>
            <div className="pe-1">
                <AdrMarkdown label="Decision rationale">{props.decisionOutcome.rationale}</AdrMarkdown>
            </div>
        </div>
    );
}

function capitaliseFirstLetter(adrStatus: string) {
    return adrStatus.charAt(0).toUpperCase() + adrStatus.slice(1);
}

export function DisplayAdrStatus(props: { adrStatus: AdrStatus }) {
    let adrStatusStyling =
        'inline rounded-full text-center text-s ps-3 pe-3 ms-3 relative bottom-1 font-bold border-solid border-2';
    const adrStatusString = capitaliseFirstLetter(props.adrStatus);

    switch (props.adrStatus) {
        case 'draft': {
            adrStatusStyling = adrStatusStyling + ' border-orange-500 text-orange-500';
            break;
        }
        case 'proposed': {
            adrStatusStyling = adrStatusStyling + ' border-teal-500 text-teal-500';
            break;
        }
        case 'accepted': {
            adrStatusStyling = adrStatusStyling + ' border-lime-500 text-lime-500';
            break;
        }
        case 'superseded': {
            adrStatusStyling = adrStatusStyling + ' border-violet-500 text-violet-500';
            break;
        }
        case 'rejected': {
            adrStatusStyling = adrStatusStyling + ' border-red-500 text-red-500';
            break;
        }
        case 'deprecated': {
            adrStatusStyling = adrStatusStyling + ' border-slate-500 text-slate-500';
        }
    }

    return <div className={adrStatusStyling}>{adrStatusString}</div>;
}
