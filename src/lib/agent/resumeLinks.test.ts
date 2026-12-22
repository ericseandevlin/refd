import { describe, expect, it } from "vitest";
import { checkLinks } from "./resumeLinks";

describe("checkLinks (#2456)", () => {
  it("keeps a link the PDF wraps right after a slash (#2877)", () => {
    expect(checkLinks(["https://linkedin.com/in/janedoe"], "Jane Doe\nlinkedin.com/in/\njanedoe\nNew York")).toEqual(["https://linkedin.com/in/janedoe"]);
    expect(checkLinks(["github.com/janedoe"], "github.com/\njanedoe")).toEqual(["github.com/janedoe"]);
    // A dropped letter is still put back from the wrapped address.
    expect(checkLinks(["https://linkedin.com/in/janedo"], "linkedin.com/in/\njanedoe")).toEqual(["https://linkedin.com/in/janedoe"]);
  });

  it("takes the address the text wraps over two lines when the model dropped a letter", () => {
    const text = "Dana Okafor\nPittsburgh, PA | dana@example.com | github.com/dokafo\nr-example\n\nExperience";
    expect(checkLinks(["github.com/dokafo-example"], text)).toEqual(["github.com/dokafor-example"]);
    expect(checkLinks(["https://github.com/dokafo-example"], text)).toEqual(["https://github.com/dokafor-example"]);
  });

  it("keeps a link the text holds, wrapped or not", () => {
    const text = "Jane Doe | https://www.jane.design | github.com/jdoe\nSenior Engineer";
    expect(checkLinks(["https://jane.design", "github.com/jdoe"], text)).toEqual(["https://jane.design", "github.com/jdoe"]);
    expect(checkLinks(["github.com/dokafor-example"], "github.com/dokafo\nr-example")).toEqual(["github.com/dokafor-example"]);
  });

  it("keeps the model's link when the text has nothing close on that site", () => {
    expect(checkLinks(["behance.net/jdoe"], "Portfolio on Behance")).toEqual(["behance.net/jdoe"]);
    expect(checkLinks(["github.com/jdoe"], "github.com/someone-else")).toEqual(["github.com/jdoe"]);
    expect(checkLinks(["github.com/jdoe"], "github.com")).toEqual(["github.com/jdoe"]);
  });

  it("takes the text's address when the model misread the host itself (#2811)", () => {
    const text = "Jane Okafor\njane@okafor.design | janeokafor.design | https://www.okafor.studio/work\nSenior Designer";
    expect(checkLinks(["janeokafr.design"], text)).toEqual(["janeokafor.design"]);
    expect(checkLinks(["https://janeokafor.desig"], text)).toEqual(["https://janeokafor.design"]);
    expect(checkLinks(["https://www.janeokafor.design/"], text)).toEqual(["https://www.janeokafor.design/"]);
    expect(checkLinks(["okafr.studio/work"], text)).toEqual(["okafor.studio/work"]);
  });

  it("keeps the model's link when no host in the text is close, and never takes an email's domain (#2811)", () => {
    const text = "Jane Okafor\njane@okafor.design | janeokafor.design";
    expect(checkLinks(["okafr.design"], text)).toEqual(["okafr.design"]);
    expect(checkLinks(["someoneelse.design"], text)).toEqual(["someoneelse.design"]);
    expect(checkLinks(["jane.design"], "jane.design.co")).toEqual(["jane.design"]);
  });
});
